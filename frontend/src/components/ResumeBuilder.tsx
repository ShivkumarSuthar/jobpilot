"use client";

import { Portal } from "./Portal";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ClipboardList,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Eye,
  FolderGit2,
  Gauge,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RESUME_TEMPLATES, ScaledA4Preview } from "@/components/ResumeDocument";
import { LiveProgress } from "@/components/LiveProgress";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, buttonClass, Card, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { MY_DESIGN, myDesignDesc, useResumeFileKind } from "@/lib/myDesign";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { saveResumePreview } from "@/lib/resumePreview";
import type { ResumeTemplateId, TailoredResume } from "@/lib/types";

type SectionKey = "contact" | "summary" | "skills" | "experience" | "projects" | "education" | "extra";

const BUILDER_STEPS: {
  id: SectionKey;
  label: string;
  heading: string;
  subtitle: string;
  done: (r: TailoredResume) => boolean;
}[] = [
    {
      id: "contact",
      label: "Header",
      heading: "Let’s start with your header",
      subtitle: "Include your full name, target role, and multiple ways for employers to reach you.",
      done: (r) => Boolean(r.name.trim() && r.contact.email.trim()),
    },
    {
      id: "summary",
      label: "Summary",
      heading: "Write a crisp professional summary",
      subtitle: "2–3 lines covering your years of experience, core stack, and biggest measurable win.",
      done: (r) => Boolean(r.summary.trim()),
    },
    {
      id: "skills",
      label: "Skills",
      heading: "Highlight your technical skills",
      subtitle: "Group your skills by category (Frontend, Backend, Cloud) so recruiters and ATS scan them fast.",
      done: (r) => r.skills.some((g) => g.items.some((s) => s.trim())),
    },
    {
      id: "experience",
      label: "Experience",
      heading: "Add your work experience",
      subtitle: "Start with your most recent role. Click the sparkle icon on any bullet to strengthen it with AI.",
      done: (r) => r.experience.some((e) => Boolean(e.title.trim() || e.company.trim())),
    },
    {
      id: "projects",
      label: "Projects",
      heading: "Showcase key projects",
      subtitle: "Optional — add live links, tech stack, and user or performance outcomes.",
      done: (r) => r.projects.some((p) => Boolean(p.name.trim())),
    },
    {
      id: "education",
      label: "Education",
      heading: "Add your education",
      subtitle: "Include your degree, college or university, graduation year, and optional honors.",
      done: (r) => r.education.some((e) => Boolean(e.degree.trim() || e.school.trim())),
    },
    {
      id: "extra",
      label: "Finish",
      heading: "Certifications, template & download",
      subtitle: "Add optional extras, choose your layout, review ATS checks, and save or export PDF.",
      done: (r) => Boolean(r.name.trim() && r.experience.some((e) => e.title.trim() || e.company.trim())),
    },
  ];

function hasResumeContent(r: TailoredResume): boolean {
  return Boolean(
    r.name.trim() ||
    r.headline.trim() ||
    r.summary.trim() ||
    r.contact.email.trim() ||
    r.contact.phone.trim() ||
    r.contact.location.trim() ||
    r.contact.links.some((l) => l.trim()) ||
    r.skills.some((g) => g.items.some((s) => s.trim())) ||
    r.experience.some((x) => x.title.trim() || x.company.trim() || x.bullets.some((b) => b.trim())) ||
    r.projects.some((p) => p.name.trim() || p.bullets.some((b) => b.trim())) ||
    r.education.some((e) => e.degree.trim() || e.school.trim()) ||
    r.certifications.some((c) => c.trim()) ||
    r.other_sections.some((sec) => sec.title.trim() && sec.items.some((it) => it.trim())),
  );
}

const PUBLIC_DRAFT_KEY = "applyalter:public_resume_draft";
const RESTORE_NEXT = encodeURIComponent("/score?tab=builder&restore=1");

const INPUT =
  "focus-ring w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted";
const WEAK_START = /^(responsible for|worked on|helped|involved in|assisted|tasked with|duties included)\b/i;
const HAS_NUMBER = /\d+\s?%|\d+\s?[xX]\b|₹\s?\d|\$\s?\d|(?<![\w.])(?!(?:19|20)\d\d\b)\d+[kKmMlL+]?\b(?!\.\d)/;

const EMPTY_RESUME: TailoredResume = {
  name: "",
  headline: "",
  contact: { email: "", phone: "", location: "", links: [""] },
  summary: "",
  skills: [{ group: "Core Skills", items: [] }],
  experience: [{ title: "", company: "", location: "", start: "", end: "Present", bullets: [""] }],
  projects: [],
  education: [{ degree: "", school: "", year: "", details: "" }],
  certifications: [],
  other_sections: [],
  notes: { keywords_used: [], not_claimed: [], changes: "" },
};

const SAMPLE_PUBLIC_RESUME: TailoredResume = {
  name: "Asha Rao",
  headline: "Full-Stack Software Engineer · React, Node.js, TypeScript",
  contact: {
    email: "asha.rao@example.com",
    phone: "+91 98765 43210",
    location: "Bengaluru, India",
    links: ["https://linkedin.com/in/asharao", "https://github.com/asharao"],
  },
  summary:
    "Software engineer with 3+ years building fast, reliable web applications in React, Next.js, and Python/Node APIs, serving 50,000+ monthly active users.",
  skills: [
    { group: "Frontend", items: ["React", "Next.js", "TypeScript", "Tailwind CSS"] },
    { group: "Backend & Data", items: ["Node.js", "Python", "FastAPI", "PostgreSQL", "Redis"] },
  ],
  experience: [
    {
      title: "Software Engineer",
      company: "Kestrel Pay",
      location: "Bengaluru",
      start: "Jun 2023",
      end: "Present",
      bullets: [
        "Rebuilt merchant checkout flow in Next.js, improving conversion by 14% across 40,000+ monthly transactions.",
        "Optimized PostgreSQL reporting queries and Redis caching, cutting p95 API latency from 620ms to 140ms.",
      ],
    },
    {
      title: "Frontend Developer",
      company: "Northwind Labs",
      location: "Pune",
      start: "Jul 2022",
      end: "May 2023",
      bullets: [
        "Shipped reusable TypeScript component library used across 4 product teams, reducing UI bugs by 30%.",
      ],
    },
  ],
  projects: [
    {
      name: "InvoiceFlow",
      link: "https://github.com/asharao/invoiceflow",
      tech: ["Next.js", "FastAPI", "PostgreSQL"],
      bullets: ["Built GST-ready PDF invoice generator used by 350+ small businesses."],
    },
  ],
  education: [
    { degree: "B.Tech in Computer Science", school: "NIT Surat", year: "2018 – 2022", details: "CGPA 8.7/10" },
  ],
  certifications: ["AWS Certified Developer – Associate"],
  other_sections: [],
  notes: { keywords_used: [], not_claimed: [], changes: "" },
};

function computeAtsHealth(r: TailoredResume) {
  const allBullets = [
    ...r.experience.flatMap((e) => e.bullets),
    ...r.projects.flatMap((p) => p.bullets),
  ]
    .map((b) => b.trim())
    .filter(Boolean);
  const withNumbers = allBullets.filter((b) => HAS_NUMBER.test(b)).length;
  const weakCount = allBullets.filter((b) => WEAK_START.test(b)).length;
  const fullText = [
    r.name,
    r.headline,
    r.summary,
    ...r.skills.flatMap((g) => [g.group, ...g.items]),
    ...r.experience.flatMap((e) => [e.title, e.company, ...e.bullets]),
    ...r.projects.flatMap((p) => [p.name, ...p.tech, ...p.bullets]),
    ...r.education.flatMap((e) => [e.degree, e.school, e.details]),
    ...r.certifications,
  ]
    .join(" ")
    .trim();
  const words = fullText ? fullText.split(/\s+/).length : 0;
  const estPages = words <= 480 ? 1 : words <= 960 ? 2 : 3;
  const linksLow = r.contact.links.join(" ").toLowerCase();
  const sectionsPresent = [
    r.skills.some((g) => g.items.length > 0),
    r.experience.length > 0,
    r.projects.length > 0,
    r.education.length > 0,
  ].filter(Boolean).length;

  const items = [
    { id: "email", ok: /[\w.+-]+@[\w-]+\.[\w.]+/.test(r.contact.email), label: "Email address" },
    { id: "phone", ok: /\d{10}/.test(r.contact.phone.replace(/\D/g, "")), label: "10+ digit phone" },
    { id: "linkedin", ok: linksLow.includes("linkedin.com/in/"), label: "LinkedIn link" },
    {
      id: "portfolio",
      ok: ["github.com/", "gitlab.com/", "portfolio", "behance.net", "dribbble.com"].some((s) => linksLow.includes(s)),
      label: "GitHub / portfolio link",
    },
    { id: "sections", ok: sectionsPresent >= 3, label: "3+ core sections" },
    {
      id: "numbers",
      ok: allBullets.length > 0 && withNumbers / allBullets.length >= 0.4,
      label: `${allBullets.length ? Math.round((100 * withNumbers) / allBullets.length) : 0}% bullets have numbers`,
    },
    { id: "verbs", ok: weakCount <= 1, label: "Strong action verbs" },
    { id: "length", ok: words >= 200 && words <= 1400, label: `${words} words (~${estPages} pg)` },
  ];
  return {
    items,
    passed: items.filter((i) => i.ok).length,
    total: items.length,
    words,
    estPages,
  };
}

function readPublicDraft(): { resume: TailoredResume; template: ResumeTemplateId; touched?: boolean } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PUBLIC_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.resume && typeof parsed.resume === "object") {
      return {
        resume: parsed.resume as TailoredResume,
        template:
          parsed.template === "modern" || parsed.template === "compact" || parsed.template === "classic"
            ? parsed.template
            : "classic",
        touched: Boolean(parsed.touched),
      };
    }
  } catch {
    /* ignore malformed draft */
  }
  return null;
}

function writePublicDraft(resume: TailoredResume, template: ResumeTemplateId, touched: boolean) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PUBLIC_DRAFT_KEY, JSON.stringify({ resume, template, touched }));
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function ResumeBuilder({
  mode = "app",
  refreshKey = 0,
  onSaved,
  onOpenScore,
}: {
  mode?: "app" | "public";
  refreshKey?: number;
  onSaved?: () => void;
  onOpenScore?: () => void;
}) {
  const isPublic = mode === "public";
  const [resume, setResume] = useState<TailoredResume | null>(null);
  const [template, setTemplate] = useState<ResumeTemplateId>("classic");
  // My design: the PDF download uses the look of the user's uploaded Word / PDF file. The builder's own template
  // (above) still draws the preview and is what gets saved; this only changes the download.
  const fileKind = useResumeFileKind(!isPublic);
  const [ownDesignPicked, setOwnDesign] = useState(() => {
    try {
      return localStorage.getItem("applyalter:pdf-template") === MY_DESIGN.id;
    } catch {
      return false;
    }
  });
  const ownDesign = ownDesignPicked && !!fileKind;
  function pickOwnDesign(on: boolean) {
    setOwnDesign(on);
    try {
      if (on) localStorage.setItem("applyalter:pdf-template", MY_DESIGN.id);
      else if (localStorage.getItem("applyalter:pdf-template") === MY_DESIGN.id) localStorage.removeItem("applyalter:pdf-template");
    } catch {
      /* ignore */
    }
  }
  const [savedSnapshot, setSavedSnapshot] = useState<{ resume: TailoredResume; template: ResumeTemplateId } | null>(null);
  const [hasUploaded, setHasUploaded] = useState(false);
  const [fromImport, setFromImport] = useState(false);
  const [restoredFromGuest, setRestoredFromGuest] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [aiImporting, setAiImporting] = useState(false);
  const [fillingProfile, setFillingProfile] = useState(false);
  const [aiSummaryBusy, setAiSummaryBusy] = useState(false);
  const [aiBulletKey, setAiBulletKey] = useState<string | null>(null);
  const [bulletMetricHint, setBulletMetricHint] = useState<Record<string, string>>({});
  const [showHealthDetails, setShowHealthDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<SectionKey>("contact");
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");
  const [zoomOpen, setZoomOpen] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    if (!importMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(e.target as Node)) {
        setImportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [importMenuOpen]);

  useEffect(() => {
    if (isPublic) {
      const draft = readPublicDraft();
      setResume(draft?.resume ?? SAMPLE_PUBLIC_RESUME);
      setTemplate(draft?.template ?? "classic");
      setSavedSnapshot({ resume: SAMPLE_PUBLIC_RESUME, template: "classic" });
      setDirty(Boolean(draft?.touched));
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const wantsRestore = params?.get("restore") === "1";

    api
      .resumeBuilder()
      .then((res) => {
        if (!active) return;
        const guest = readPublicDraft();
        const shouldRestore = Boolean(guest?.touched && (wantsRestore || !res.has_uploaded_resume));
        if (shouldRestore && guest) {
          setResume(guest.resume);
          setTemplate(guest.template);
          setDirty(true);
          setRestoredFromGuest(true);
          try {
            localStorage.removeItem(PUBLIC_DRAFT_KEY);
          } catch {
            /* ignore */
          }
          toastRef.current("Your resume draft was restored. Press Save Resume to sync & download PDF.");
        } else {
          setResume(res.resume);
          setTemplate(res.template);
          setDirty(false);
        }
        setSavedSnapshot({ resume: res.resume, template: res.template });
        setHasUploaded(res.has_uploaded_resume);
        setFromImport(res.from_import);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Could not load Resume Builder");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isPublic, refreshKey]);

  const health = useMemo(() => (resume ? computeAtsHealth(resume) : null), [resume]);

  function update(patch: Partial<TailoredResume>) {
    setResume((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (isPublic) writePublicDraft(next, template, true);
      return next;
    });
    setDirty(true);
  }

  function selectTemplate(nextTpl: ResumeTemplateId) {
    setTemplate(nextTpl);
    pickOwnDesign(false);
    setDirty(true);
    if (isPublic && resume) writePublicDraft(resume, nextTpl, true);
  }

  function requireAccount(reason: string) {
    if (resume) writePublicDraft(resume, template, true);
    setGateReason(reason);
  }

  async function save() {
    if (!resume) return;
    if (isPublic) {
      requireAccount("Save your resume, unlock AI-powered review, and sync it with job matching.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await api.saveResumeBuilder(resume, template);
      setResume(res.resume);
      setTemplate(res.template);
      setSavedSnapshot({ resume: res.resume, template: res.template });
      setDirty(false);
      setFromImport(false);
      setRestoredFromGuest(false);
      setHasUploaded(true);
      toast(
        res.personalized
          ? `Resume saved and job search updated (${res.personalized.keywords.join(", ")})`
          : "Resume saved & synced with Resume Score",
      );
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save resume");
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    if (!savedSnapshot) return;
    const ok = await swalConfirm({
      title: "Discard unsaved changes?",
      text: isPublic
        ? "Your draft edits will revert to the sample resume."
        : "Your edits in Resume Builder will revert to the last saved version.",
      confirmText: "Yes, discard",
      cancelText: "Keep editing",
      icon: "warning",
    });
    if (!ok) return;
    if (isPublic) {
      try {
        localStorage.removeItem(PUBLIC_DRAFT_KEY);
      } catch {
        /* ignore */
      }
    }
    setResume(savedSnapshot.resume);
    setTemplate(savedSnapshot.template);
    setDirty(false);
    setFromImport(false);
    setRestoredFromGuest(false);
    setError(null);
    toast("Changes discarded");
  }

  async function downloadPdf() {
    if (!resume) return;
    if (isPublic) {
      requireAccount("Sign up free or log in to download your ATS-ready PDF resume.");
      return;
    }
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await api.downloadResumePdf(resume, ownDesign ? MY_DESIGN.id : template);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Downloaded ${filename}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not download PDF");
    } finally {
      setDownloading(false);
    }
  }

  async function importFromUploaded(useAi = false) {
    if (useAi && !isPublic) {
      const ok = await confirmCoinAction({ kinds: ["resume_import"], action: "AI resume import" });
      if (!ok) return;
    }
    if (useAi) setAiImporting(true);
    else setImporting(true);
    setError(null);
    try {
      const res = useAi ? await api.aiImportResumeToBuilder() : await api.importResumeToBuilder();
      setResume(res.resume);
      setDirty(true);
      setFromImport(true);
      toast(useAi ? "Smart AI import complete — review and press Save." : "Imported your uploaded resume. Review and press Save.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import uploaded resume");
    } finally {
      setImporting(false);
      setAiImporting(false);
    }
  }

  async function fillFromProfile() {
    if (!resume) return;
    setFillingProfile(true);
    setError(null);
    try {
      const res = await api.fillBuilderFromProfile(resume);
      setResume(res.resume);
      setDirty(true);
      toast("Filled empty contact/education fields from your Apply profile.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Apply profile");
    } finally {
      setFillingProfile(false);
    }
  }

  async function writeAiSummary() {
    if (!resume) return;
    if (isPublic) {
      requireAccount("Sign up free or log in to generate a tailored summary with AI.");
      return;
    }
    const ok = await confirmCoinAction({
      kinds: ["resume_summary"],
      action: "AI resume summary",
      isRedo: !!resume.summary.trim(),
    });
    if (!ok) return;
    setAiSummaryBusy(true);
    setError(null);
    try {
      const res = await api.aiBuilderSummary(resume);
      update({ summary: res.summary });
      toast("AI summary written from your experience & skills");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not write summary");
    } finally {
      setAiSummaryBusy(false);
    }
  }

  async function improveBullet(key: string, bullet: string, context: string, applyText: (next: string) => void) {
    if (isPublic) {
      requireAccount("Sign up free or log in to rewrite bullet points with AI.");
      return;
    }
    if (bullet.trim().length < 4) {
      toast("Type a short bullet first so AI has real facts to rewrite.", "info");
      return;
    }
    const ok = await confirmCoinAction({ kinds: ["resume_bullet"], action: "AI bullet rewrite" });
    if (!ok) return;
    setAiBulletKey(key);
    setError(null);
    try {
      const res = await api.aiBuilderBullet(bullet, resume?.headline || "", context);
      applyText(res.after);
      if (res.ask_metric) {
        setBulletMetricHint((prev) => ({ ...prev, [key]: res.ask_metric }));
      } else {
        setBulletMetricHint((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
      toast("Bullet improved with strong action verb");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not improve bullet");
    } finally {
      setAiBulletKey(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 !rounded-2xl" />
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-[520px] !rounded-2xl lg:col-span-6" />
          <Skeleton className="h-[520px] !rounded-2xl lg:col-span-6" />
        </div>
      </div>
    );
  }

  if (!resume) {
    return <ErrorBox message={error || "Could not initialize Resume Builder"} />;
  }

  function openPreviewInNewTab(previewResume: TailoredResume, tpl: ResumeTemplateId, isSample: boolean) {
    saveResumePreview({ resume: previewResume, template: tpl, isSample });
    window.open("/print/resume/preview", "_blank", "noopener,noreferrer");
  }

  return (
    // @container: the three-pane layout (steps | form | A4 preview) depends on the room the builder really has,
    // not the screen: next to the app sidebar a 1024-1340px screen left the form ~200-380px wide.
    <div className="@container space-y-5">
      <ErrorBox message={error} />

      {restoredFromGuest && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-soft/50 px-4 py-3 text-sm">
          <p>
            <b>Draft restored!</b> Press <b>Save Resume</b> to save it to your account, download your PDF, and check your
            Market Score.
          </p>
        </div>
      )}

      {!isPublic && fromImport && !restoredFromGuest && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-soft/50 px-4 py-3 text-sm">
          <p>
            <b>Pre-filled from your uploaded resume.</b> Review the sections below and press <b>Save Resume</b> to lock in
            this formatted version.
          </p>
        </div>
      )}

      {(() => {
        const stepIdx = Math.max(0, BUILDER_STEPS.findIndex((s) => s.id === openSection));
        const activeStep = BUILDER_STEPS[stepIdx] ?? BUILDER_STEPS[0];
        const previewHasContent = hasResumeContent(resume);
        const previewResume = previewHasContent ? resume : SAMPLE_PUBLIC_RESUME;

        return (
          <>
            {/* Top toolbar: mobile uses a clean 1-line bar (Save status + PDF + Tools menu); desktop shows full inline controls */}
            <div className="rounded-xl border border-border bg-surface px-3 py-2.5 sm:rounded-2xl sm:px-4 sm:py-3">
              {/* Mobile single-row bar (< sm): guaranteed no wrapping even at 320px */}
              <div className="flex items-center justify-between gap-2 sm:hidden">
                <div className="flex min-w-0 items-center gap-2">
                  {isPublic ? (
                    <Button variant="primary" size="sm" onClick={save} className="!h-9 !px-3 !text-xs">
                      <Save className="h-3.5 w-3.5" /> Save &amp; Export
                    </Button>
                  ) : dirty ? (
                    <Button variant="primary" size="sm" loading={saving} onClick={save} className="!h-9 !px-3 !text-xs">
                      {!saving && <Save className="h-3.5 w-3.5" />} Save
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                      <Check className="h-3.5 w-3.5 text-success" />
                      <span>Saved</span>
                      {health && (
                        <>
                          <span aria-hidden className="text-border">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenSection("extra");
                              setMobilePane("edit");
                            }}
                            className="font-medium text-body underline-offset-2 hover:underline"
                          >
                            ATS {health.passed}/{health.total}
                          </button>
                        </>
                      )}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={!isPublic && downloading}
                    onClick={downloadPdf}
                    className="!h-9 !px-3 !text-xs"
                  >
                    {!( !isPublic && downloading ) && <Download className="h-3.5 w-3.5" />}
                    <span>PDF</span>
                    {isPublic && <Lock className="h-3 w-3 opacity-60" />}
                  </Button>

                  <div ref={importMenuRef} className="relative">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={fillingProfile || importing || aiImporting}
                      onClick={() => setImportMenuOpen((v) => !v)}
                      aria-expanded={importMenuOpen}
                      aria-label="More resume actions"
                      className="!h-9 !px-2.5 !text-xs"
                    >
                      <span>Tools</span>
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${importMenuOpen ? "rotate-180" : ""}`} />
                    </Button>
                    {importMenuOpen && (
                      <div
                        role="menu"
                        className="card absolute top-full right-0 z-30 mt-1.5 w-56 p-1.5 shadow-xl"
                      >
                        {isPublic ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setImportMenuOpen(false);
                                requireAccount("Sign up free or log in to unlock AI-powered resume review & market score.");
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2"
                            >
                              <span className="flex items-center gap-2">
                                <Sparkles className="h-3.5 w-3.5 text-muted" /> AI Review
                              </span>
                              <Lock className="h-3 w-3 text-muted" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResume(EMPTY_RESUME);
                                writePublicDraft(EMPTY_RESUME, template, true);
                                setDirty(true);
                                setImportMenuOpen(false);
                                toast("Cleared — start typing your own resume");
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2"
                            >
                              <Eraser className="h-3.5 w-3.5 text-muted" /> Start blank
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                update(SAMPLE_PUBLIC_RESUME);
                                setImportMenuOpen(false);
                                toast("Sample resume loaded");
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-muted" /> Load sample
                            </button>
                            {dirty && (
                              <button
                                type="button"
                                onClick={() => {
                                  setImportMenuOpen(false);
                                  discard();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-danger hover:bg-danger-soft/50"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Discard changes
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {onOpenScore && (
                              <button
                                type="button"
                                onClick={() => {
                                  setImportMenuOpen(false);
                                  onOpenScore();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2"
                              >
                                <Gauge className="h-3.5 w-3.5 text-muted" /> Check Resume Score
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={fillingProfile}
                              onClick={() => {
                                setImportMenuOpen(false);
                                fillFromProfile();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2 disabled:opacity-50"
                            >
                              <ClipboardList className="h-3.5 w-3.5 text-muted" /> Fill from profile
                            </button>
                            {hasUploaded && (
                              <>
                                <button
                                  type="button"
                                  disabled={importing}
                                  onClick={() => {
                                    setImportMenuOpen(false);
                                    importFromUploaded(false);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2 disabled:opacity-50"
                                >
                                  <RefreshCw className="h-3.5 w-3.5 text-muted" /> Re-import uploaded resume
                                </button>
                                <button
                                  type="button"
                                  disabled={aiImporting}
                                  onClick={() => {
                                    setImportMenuOpen(false);
                                    importFromUploaded(true);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-2 disabled:opacity-50"
                                >
                                  <Sparkles className="h-3.5 w-3.5 text-muted" /> AI Import
                                </button>
                              </>
                            )}
                            {dirty && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => {
                                  setImportMenuOpen(false);
                                  discard();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-danger hover:bg-danger-soft/50 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Discard changes
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Tablet & Desktop full inline toolbar */}
              <div className="hidden flex-wrap items-center justify-between gap-3 sm:flex">
                <div className="flex flex-wrap items-center gap-2">
                  {isPublic ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setResume(EMPTY_RESUME);
                          writePublicDraft(EMPTY_RESUME, template, true);
                          setDirty(true);
                          toast("Cleared — start typing your own resume");
                        }}
                      >
                        <Eraser className="h-3.5 w-3.5" /> Start blank
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          update(SAMPLE_PUBLIC_RESUME);
                          toast("Sample resume loaded");
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Load sample
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="ghost" size="sm" loading={fillingProfile} onClick={fillFromProfile}>
                        {!fillingProfile && <ClipboardList className="h-3.5 w-3.5" />} Fill from profile
                      </Button>
                      {hasUploaded && (
                        <>
                          <Button variant="ghost" size="sm" loading={importing} onClick={() => importFromUploaded(false)}>
                            {!importing && <RefreshCw className="h-3.5 w-3.5" />} Re-import
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={aiImporting}
                            title="Use AI to parse messy multi-column PDFs cleanly (1 spark)"
                            onClick={() => importFromUploaded(true)}
                          >
                            {!aiImporting && <Sparkles className="h-3.5 w-3.5" />} AI Import (1c)
                          </Button>
                        </>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {health && (
                    <button
                      type="button"
                      onClick={() => setOpenSection("extra")}
                      className="focus-ring inline-flex items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface-2"
                      title="View ATS readiness checklist"
                    >
                      <span>
                        ATS {health.passed}/{health.total}
                      </span>
                      <span className="text-muted">· ~{health.estPages} pg</span>
                    </button>
                  )}
                  {isPublic ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => requireAccount("Sign up free or log in to unlock AI-powered resume review & market score.")}
                      >
                        <Sparkles className="h-3.5 w-3.5" /> AI Review <Lock className="h-3 w-3 opacity-60" />
                      </Button>
                      <Button variant="secondary" size="sm" onClick={downloadPdf}>
                        <Download className="h-3.5 w-3.5" /> PDF <Lock className="h-3 w-3 opacity-60" />
                      </Button>
                      {dirty && (
                        <Button variant="ghost" size="sm" onClick={discard}>
                          <RotateCcw className="h-3.5 w-3.5" /> Discard
                        </Button>
                      )}
                      <Button variant="primary" size="sm" onClick={save}>
                        <Save className="h-3.5 w-3.5" /> Save &amp; Export
                      </Button>
                    </>
                  ) : (
                    <>
                      {onOpenScore && (
                        <Button variant="secondary" size="sm" onClick={onOpenScore}>
                          <Gauge className="h-3.5 w-3.5" /> Check Score
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" loading={downloading} onClick={downloadPdf}>
                        {!downloading && <Download className="h-3.5 w-3.5" />} Download PDF
                      </Button>
                      {dirty && (
                        <Button variant="ghost" size="sm" onClick={discard} disabled={saving}>
                          <RotateCcw className="h-3.5 w-3.5" /> Discard
                        </Button>
                      )}
                      <Button variant={dirty ? "primary" : "soft"} size="sm" loading={saving} onClick={save}>
                        {!saving && (dirty ? <Save className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5 text-success" />)}
                        <span>{dirty ? "Save Resume" : "Saved"}</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <LiveProgress
              active={aiImporting || importing || fillingProfile}
              compact
              title={aiImporting ? "Parsing uploaded resume with AI" : importing ? "Importing uploaded resume" : "Filling from profile"}
              steps={
                aiImporting
                  ? ["Reading your uploaded document", "Extracting experience & skills", "Populating builder steps"]
                  : ["Loading saved details", "Populating builder steps"]
              }
              intervalMs={2400}
            />

            {/* Mobile multi-step wizard stepper + Preview toggle */}
            <div className="rounded-xl border border-border bg-surface p-3 @5xl:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted">
                    Step {stepIdx + 1} of {BUILDER_STEPS.length}
                  </p>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {mobilePane === "preview" ? "Live A4 Preview" : activeStep.label}
                  </p>
                </div>
                <Button
                  variant={mobilePane === "preview" ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => setMobilePane((m) => (m === "edit" ? "preview" : "edit"))}
                  className="!h-8 shrink-0 !px-3 !text-xs"
                >
                  {mobilePane === "preview" ? (
                    <>
                      <Pencil className="h-3.5 w-3.5" /> Back to Edit
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </>
                  )}
                </Button>
              </div>

              {mobilePane === "edit" && (
                <div className="relative mt-3 px-1">
                  {/* Track line behind step nodes */}
                  <div aria-hidden className="absolute top-3.5 right-4 left-4 h-0.5 bg-border">
                    <div
                      className="h-full bg-foreground transition-all duration-200"
                      style={{ width: `${(stepIdx / Math.max(1, BUILDER_STEPS.length - 1)) * 100}%` }}
                    />
                  </div>
                  <ol className="relative flex items-center justify-between">
                    {BUILDER_STEPS.map((st, idx) => {
                      const active = st.id === openSection;
                      const done = st.done(resume);
                      return (
                        <li key={st.id} className="flex flex-col items-center">
                          <button
                            type="button"
                            onClick={() => (setOpenSection(st.id), setMobilePane("edit"))}
                            title={`${idx + 1}. ${st.label}`}
                            aria-label={`Step ${idx + 1}: ${st.label}`}
                            aria-current={active ? "step" : undefined}
                            className={`focus-ring grid h-7 w-7 cursor-pointer place-items-center rounded-full border text-xs font-semibold tabular-nums transition ${
                              active
                                ? "border-foreground bg-foreground text-background ring-4 ring-foreground/15"
                                : done
                                  ? "border-foreground/50 bg-surface text-foreground"
                                  : "border-border bg-surface text-muted"
                            }`}
                          >
                            {done && !active ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>

            {/* 3-Column Guided Wizard: Stepper Rail (Left) + Active Step Form (Center) + Scaled A4 Preview (Right) */}
            <div className="grid items-start gap-4 @5xl:grid-cols-[172px_minmax(0,1fr)_300px] @6xl:gap-5 @6xl:grid-cols-[188px_minmax(0,1fr)_350px] @7xl:grid-cols-[205px_minmax(0,1fr)_390px]">
              {/* Left Stepper Rail */}
              <aside className="hidden rounded-2xl border border-border bg-surface p-4 @5xl:sticky @5xl:top-6 @5xl:flex @5xl:flex-col">
                <p className="mb-3 text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Step {stepIdx + 1} of {BUILDER_STEPS.length}
                </p>
                <ol className="space-y-1">
                  {BUILDER_STEPS.map((st, idx) => {
                    const active = st.id === openSection;
                    const done = st.done(resume);
                    const last = idx === BUILDER_STEPS.length - 1;
                    return (
                      <li key={st.id} className="relative">
                        {!last && (
                          <span
                            aria-hidden
                            className={`absolute top-8 left-[15px] h-4 w-px ${done ? "bg-accent/50" : "bg-border"}`}
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setOpenSection(st.id)}
                          className={`focus-ring flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition ${active
                            ? "bg-accent-soft/55 font-semibold text-foreground"
                            : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                            }`}
                        >
                          <span
                            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums transition ${active
                              ? "border-accent bg-accent text-[var(--accent-fg)]"
                              : done
                                ? "border-accent/50 bg-accent-soft text-accent"
                                : "border-border bg-surface text-muted"
                              }`}
                          >
                            {done && !active ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                          </span>
                          <span className="truncate">{st.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {health && (
                  <div className="mt-4 border-t border-border pt-3 text-xs">
                    <div className="flex items-center justify-between font-medium">
                      <span className="text-muted">ATS readiness</span>
                      <span className="tabular-nums">
                        {health.passed}/{health.total}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${Math.round((100 * health.passed) / health.total)}%` }}
                      />
                    </div>
                  </div>
                )}
              </aside>

              {/* Center Active Step Form */}
              <div className={`min-w-0 flex-col gap-3.5 @5xl:flex ${mobilePane === "preview" ? "hidden @5xl:flex" : "flex"}`}>
                <div className="shrink-0">
                  <p className="hidden text-xs font-semibold tracking-wide text-accent uppercase @5xl:block">
                    Step {stepIdx + 1} · {activeStep.label}
                  </p>
                  <h2 className="text-lg font-semibold tracking-tight sm:text-2xl @5xl:mt-1">{activeStep.heading}</h2>
                  <p className="mt-0.5 text-xs text-muted sm:text-sm">{activeStep.subtitle}</p>
                </div>

                <Card className="space-y-4">
                  {openSection === "contact" && (
                    <div className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Full name *">
                          <input
                            className={INPUT}
                            value={resume.name}
                            placeholder="e.g. Asha Sharma"
                            onChange={(e) => update({ name: e.target.value })}
                          />
                        </Field>
                        <Field label="Target headline / role">
                          <input
                            className={INPUT}
                            value={resume.headline}
                            placeholder="e.g. Full-Stack Developer · React, Node.js"
                            onChange={(e) => update({ headline: e.target.value })}
                          />
                        </Field>
                        <Field label="Email *">
                          <input
                            type="email"
                            className={INPUT}
                            value={resume.contact.email}
                            placeholder="asha@example.com"
                            onChange={(e) => update({ contact: { ...resume.contact, email: e.target.value } })}
                          />
                        </Field>
                        <Field label="Phone">
                          <input
                            className={INPUT}
                            value={resume.contact.phone}
                            placeholder="+91 98765 43210"
                            onChange={(e) => update({ contact: { ...resume.contact, phone: e.target.value } })}
                          />
                        </Field>
                        <Field label="City / Location" className="sm:col-span-2">
                          <input
                            className={INPUT}
                            value={resume.contact.location}
                            placeholder="Bengaluru, India"
                            onChange={(e) => update({ contact: { ...resume.contact, location: e.target.value } })}
                          />
                        </Field>
                      </div>
                      <div className="space-y-2 border-t border-border pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted">Profile links (LinkedIn, GitHub, Portfolio)</span>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                            onClick={() => update({ contact: { ...resume.contact, links: [...resume.contact.links, ""] } })}
                          >
                            <Plus className="h-3.5 w-3.5" /> Add link
                          </button>
                        </div>
                        {resume.contact.links.map((link, idx) => (
                          <div key={idx} className="flex gap-2">
                            <input
                              className={INPUT}
                              value={link}
                              placeholder="https://linkedin.com/in/yourname"
                              onChange={(e) =>
                                update({
                                  contact: {
                                    ...resume.contact,
                                    links: replaceAt(resume.contact.links, idx, e.target.value),
                                  },
                                })
                              }
                            />
                            <IconBtn
                              title="Remove link"
                              onClick={() =>
                                update({
                                  contact: { ...resume.contact, links: removeAt(resume.contact.links, idx) },
                                })
                              }
                            >
                              <Trash2 className="h-4 w-4" />
                            </IconBtn>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {openSection === "summary" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted">
                          {resume.summary ? `${resume.summary.split(/\s+/).filter(Boolean).length} words · ` : ""}
                          Avoid first-person (&ldquo;I&rdquo;, &ldquo;my&rdquo;) for higher ATS clarity.
                        </span>
                        <Button variant="secondary" size="sm" loading={aiSummaryBusy} onClick={writeAiSummary}>
                          {!aiSummaryBusy && <Sparkles className="h-3.5 w-3.5" />}
                          {isPublic ? (
                            <>
                              Write with AI <Lock className="h-3 w-3 opacity-60" />
                            </>
                          ) : (
                            "Write with AI (1c)"
                          )}
                        </Button>
                      </div>
                      <LiveProgress
                        active={aiSummaryBusy}
                        compact
                        title="Writing professional summary"
                        steps={["Reading your experience & skills", "Highlighting top impact", "Polishing ATS summary"]}
                        intervalMs={2000}
                      />
                      <textarea
                        className={`${INPUT} min-h-[140px] leading-relaxed`}
                        value={resume.summary}
                        placeholder="Summarize your role, years of experience, core stack, and biggest measurable win in 2–3 sentences."
                        onChange={(e) => update({ summary: e.target.value })}
                      />
                    </div>
                  )}

                  {openSection === "skills" && (
                    <div className="space-y-3">
                      {resume.skills.map((grp, i) => (
                        <div key={i} className="space-y-2 rounded-xl border border-border bg-surface-2/40 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-muted uppercase">Group {i + 1}</span>
                            <ItemActions
                              index={i}
                              total={resume.skills.length}
                              onMove={(d) => update({ skills: moveItem(resume.skills, i, d) })}
                              onRemove={() => update({ skills: removeAt(resume.skills, i) })}
                            />
                          </div>
                          <input
                            className={INPUT}
                            value={grp.group}
                            placeholder="Category (e.g. Frontend, Backend, Tools)"
                            onChange={(e) => update({ skills: replaceAt(resume.skills, i, { ...grp, group: e.target.value }) })}
                          />
                          <input
                            className={INPUT}
                            value={grp.items.join(", ")}
                            placeholder="React, TypeScript, Next.js, Tailwind CSS"
                            onChange={(e) =>
                              update({
                                skills: replaceAt(resume.skills, i, {
                                  ...grp,
                                  items: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                                }),
                              })
                            }
                          />
                        </div>
                      ))}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => update({ skills: [...resume.skills, { group: "", items: [] }] })}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add skill group
                      </Button>
                    </div>
                  )}

                  {openSection === "experience" && (
                    <div className="space-y-4">
                      <LiveProgress
                        active={!!aiBulletKey && aiBulletKey.startsWith("exp-")}
                        compact
                        title="Strengthening bullet with AI"
                        steps={["Adding strong action verb", "Highlighting measurable impact"]}
                        intervalMs={1600}
                      />
                      {resume.experience.map((exp, i) => {
                        const setExp = (patch: Partial<typeof exp>) =>
                          update({ experience: replaceAt(resume.experience, i, { ...exp, ...patch }) });
                        return (
                          <div key={i} className="space-y-2.5 rounded-xl border border-border bg-surface-2/40 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-muted uppercase">
                                Role {i + 1}
                                {exp.title ? ` · ${exp.title}` : ""}
                              </span>
                              <ItemActions
                                index={i}
                                total={resume.experience.length}
                                onMove={(d) => update({ experience: moveItem(resume.experience, i, d) })}
                                onRemove={() => update({ experience: removeAt(resume.experience, i) })}
                              />
                            </div>
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <input className={INPUT} value={exp.title} placeholder="Job Title" onChange={(e) => setExp({ title: e.target.value })} />
                              <input className={INPUT} value={exp.company} placeholder="Company" onChange={(e) => setExp({ company: e.target.value })} />
                              <input className={INPUT} value={exp.location} placeholder="Location (e.g. Pune / Remote)" onChange={(e) => setExp({ location: e.target.value })} />
                              <div className="grid grid-cols-2 gap-2">
                                <input className={INPUT} value={exp.start} placeholder="Start (Jan 2023)" onChange={(e) => setExp({ start: e.target.value })} />
                                <input className={INPUT} value={exp.end} placeholder="End (Present)" onChange={(e) => setExp({ end: e.target.value })} />
                              </div>
                            </div>
                            <BulletList
                              keyPrefix={`exp-${i}`}
                              bullets={exp.bullets}
                              placeholder="Built X using Y, improving Z by 35%"
                              onChange={(bullets) => setExp({ bullets })}
                              isPublic={isPublic}
                              aiBulletKey={aiBulletKey}
                              metricHints={bulletMetricHint}
                              onImprove={(idx, txt) =>
                                improveBullet(
                                  `exp-${i}-${idx}`,
                                  txt,
                                  [exp.title, exp.company].filter(Boolean).join(" at "),
                                  (next) => setExp({ bullets: replaceAt(exp.bullets, idx, next) }),
                                )
                              }
                            />
                          </div>
                        );
                      })}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          update({
                            experience: [
                              ...resume.experience,
                              { title: "", company: "", location: "", start: "", end: "Present", bullets: [""] },
                            ],
                          })
                        }
                      >
                        <Plus className="h-3.5 w-3.5" /> Add experience
                      </Button>
                    </div>
                  )}

                  {openSection === "projects" && (
                    <div className="space-y-4">
                      <LiveProgress
                        active={!!aiBulletKey && aiBulletKey.startsWith("proj-")}
                        compact
                        title="Strengthening project bullet"
                        steps={["Sharpening action verb", "Framing outcome cleanly"]}
                        intervalMs={1600}
                      />
                      {resume.projects.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center">
                          <FolderGit2 className="mx-auto mb-2 h-6 w-6 text-muted" />
                          <p className="text-sm font-medium">No projects added yet</p>
                          <p className="mt-1 text-xs text-muted">
                            Add a project to show real shipped work, or continue straight to Education.
                          </p>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="mt-4"
                            onClick={() =>
                              update({ projects: [{ name: "", link: "", tech: [], bullets: [""] }] })
                            }
                          >
                            <Plus className="h-3.5 w-3.5" /> Add your first project
                          </Button>
                        </div>
                      ) : (
                        <>
                          {resume.projects.map((proj, i) => {
                            const setProj = (patch: Partial<typeof proj>) =>
                              update({ projects: replaceAt(resume.projects, i, { ...proj, ...patch }) });
                            return (
                              <div key={i} className="space-y-2.5 rounded-xl border border-border bg-surface-2/40 p-3.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-muted uppercase">
                                    Project {i + 1}
                                    {proj.name ? ` · ${proj.name}` : ""}
                                  </span>
                                  <ItemActions
                                    index={i}
                                    total={resume.projects.length}
                                    onMove={(d) => update({ projects: moveItem(resume.projects, i, d) })}
                                    onRemove={() => update({ projects: removeAt(resume.projects, i) })}
                                  />
                                </div>
                                <div className="grid gap-2.5 sm:grid-cols-2">
                                  <input className={INPUT} value={proj.name} placeholder="Project name" onChange={(e) => setProj({ name: e.target.value })} />
                                  <input className={INPUT} value={proj.link} placeholder="GitHub / Live URL" onChange={(e) => setProj({ link: e.target.value })} />
                                </div>
                                <input
                                  className={INPUT}
                                  value={proj.tech.join(", ")}
                                  placeholder="Tech stack (comma separated: React, FastAPI, PostgreSQL)"
                                  onChange={(e) =>
                                    setProj({ tech: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })
                                  }
                                />
                                <BulletList
                                  keyPrefix={`proj-${i}`}
                                  bullets={proj.bullets}
                                  placeholder="Designed and shipped..., serving 1,200+ users"
                                  onChange={(bullets) => setProj({ bullets })}
                                  isPublic={isPublic}
                                  aiBulletKey={aiBulletKey}
                                  metricHints={bulletMetricHint}
                                  onImprove={(idx, txt) =>
                                    improveBullet(
                                      `proj-${i}-${idx}`,
                                      txt,
                                      proj.name || "Project",
                                      (next) => setProj({ bullets: replaceAt(proj.bullets, idx, next) }),
                                    )
                                  }
                                />
                              </div>
                            );
                          })}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              update({ projects: [...resume.projects, { name: "", link: "", tech: [], bullets: [""] }] })
                            }
                          >
                            <Plus className="h-3.5 w-3.5" /> Add project
                          </Button>
                        </>
                      )}
                    </div>
                  )}

                  {openSection === "education" && (
                    <div className="space-y-3">
                      {resume.education.map((edu, i) => {
                        const setEdu = (patch: Partial<typeof edu>) =>
                          update({ education: replaceAt(resume.education, i, { ...edu, ...patch }) });
                        return (
                          <div key={i} className="space-y-2.5 rounded-xl border border-border bg-surface-2/40 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-muted uppercase">Education {i + 1}</span>
                              <ItemActions
                                index={i}
                                total={resume.education.length}
                                onMove={(d) => update({ education: moveItem(resume.education, i, d) })}
                                onRemove={() => update({ education: removeAt(resume.education, i) })}
                              />
                            </div>
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <input className={INPUT} value={edu.degree} placeholder="Degree (e.g. B.Tech in CSE)" onChange={(e) => setEdu({ degree: e.target.value })} />
                              <input className={INPUT} value={edu.school} placeholder="College / University" onChange={(e) => setEdu({ school: e.target.value })} />
                              <input className={INPUT} value={edu.year} placeholder="Year (e.g. 2020 – 2024)" onChange={(e) => setEdu({ year: e.target.value })} />
                              <input className={INPUT} value={edu.details} placeholder="CGPA / Honors (optional)" onChange={(e) => setEdu({ details: e.target.value })} />
                            </div>
                          </div>
                        );
                      })}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          update({ education: [...resume.education, { degree: "", school: "", year: "", details: "" }] })
                        }
                      >
                        <Plus className="h-3.5 w-3.5" /> Add education
                      </Button>
                    </div>
                  )}

                  {openSection === "extra" && (
                    <div className="space-y-5">
                      <div>
                        <p className="mb-2.5 text-xs font-semibold tracking-wide text-muted uppercase">Template style</p>
                        <div className="grid gap-2.5">
                          {fileKind && (
                            <button
                              type="button"
                              onClick={() => pickOwnDesign(true)}
                              className={`focus-ring flex w-full cursor-pointer items-center gap-3.5 rounded-xl border px-3.5 py-3 text-left transition ${ownDesign
                                ? "border-accent bg-accent-soft/40 ring-1 ring-accent"
                                : "border-border bg-surface hover:border-foreground/40"
                                }`}
                            >
                              <span className="grid h-12 w-10 shrink-0 place-items-center rounded border border-neutral-300 bg-white text-neutral-500">
                                <FileText className="h-5 w-5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-foreground">{MY_DESIGN.name}</span>
                                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-muted">
                                    {MY_DESIGN.tag}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs leading-snug text-muted">
                                  {myDesignDesc(fileKind)} The preview here shows the words; the PDF has your design.
                                </p>
                              </div>
                              <span
                                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition ${ownDesign
                                  ? "border-accent bg-accent text-[var(--accent-fg)]"
                                  : "border-border bg-surface text-transparent"
                                  }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            </button>
                          )}
                          {RESUME_TEMPLATES.map((t) => {
                            const active = template === t.id && !ownDesign;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => selectTemplate(t.id)}
                                className={`focus-ring flex w-full cursor-pointer items-center gap-3.5 rounded-xl border px-3.5 py-3 text-left transition ${active
                                  ? "border-accent bg-accent-soft/40 ring-1 ring-accent"
                                  : "border-border bg-surface hover:border-foreground/40"
                                  }`}
                              >
                                <TemplateThumbnail id={t.id} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold text-foreground">{t.name}</span>
                                    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-muted">
                                      {t.tag}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs leading-snug text-muted">{t.desc}</p>
                                </div>
                                <span
                                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition ${active
                                    ? "border-accent bg-accent text-[var(--accent-fg)]"
                                    : "border-border bg-surface text-transparent"
                                    }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {health && (
                        <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold">
                              ATS Readiness: {health.passed}/{health.total} checks passed · {health.words} words (~{health.estPages}{" "}
                              {health.estPages === 1 ? "page" : "pages"})
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowHealthDetails((v) => !v)}
                              className="inline-flex items-center gap-1 font-medium text-muted hover:text-foreground"
                            >
                              {showHealthDetails ? "Hide details" : "Show details"}
                              <ChevronDown className={`h-3.5 w-3.5 transition ${showHealthDetails ? "rotate-180" : ""}`} />
                            </button>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full bg-accent transition-all"
                              style={{ width: `${Math.round((100 * health.passed) / health.total)}%` }}
                            />
                          </div>
                          {(!showHealthDetails || showHealthDetails) && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {health.items.map((item) => (
                                <span
                                  key={item.id}
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${item.ok
                                    ? "bg-success-soft text-success"
                                    : "bg-danger-soft text-danger"
                                    }`}
                                >
                                  {item.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                                  {item.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="border-t border-border pt-4">
                        <p className="mb-2 text-xs font-medium text-muted">Certifications (optional)</p>
                        <BulletList
                          keyPrefix="cert"
                          bullets={resume.certifications}
                          placeholder="AWS Certified Developer – Associate (2025)"
                          addLabel="Add certification"
                          checkImpact={false}
                          onChange={(certifications) => update({ certifications })}
                        />
                      </div>

                      <div className="space-y-3 border-t border-border pt-4">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-medium text-muted">Custom sections (Awards, Languages, Publications...)</p>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              update({ other_sections: [...resume.other_sections, { title: "", items: [""] }] })
                            }
                          >
                            <Layers className="h-3.5 w-3.5" /> Add section
                          </Button>
                        </div>
                        {resume.other_sections.map((sec, i) => (
                          <div key={i} className="space-y-2 rounded-xl border border-border bg-surface-2/40 p-3">
                            <div className="flex items-center gap-2">
                              <input
                                className={INPUT}
                                value={sec.title}
                                placeholder="Section title (e.g. Achievements)"
                                onChange={(e) =>
                                  update({ other_sections: replaceAt(resume.other_sections, i, { ...sec, title: e.target.value }) })
                                }
                              />
                              <IconBtn
                                title="Remove section"
                                onClick={() => update({ other_sections: removeAt(resume.other_sections, i) })}
                              >
                                <Trash2 className="h-4 w-4" />
                              </IconBtn>
                            </div>
                            <BulletList
                              keyPrefix={`other-${i}`}
                              bullets={sec.items}
                              placeholder="Item..."
                              checkImpact={false}
                              onChange={(items) =>
                                update({ other_sections: replaceAt(resume.other_sections, i, { ...sec, items }) })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>

                {/* Step Footer: Back / Continue */}
                <div className="flex shrink-0 items-center justify-between gap-3 pt-0.5">
                  <Button
                    variant="secondary"
                    size="md"
                    className="shrink-0"
                    disabled={stepIdx === 0}
                    onClick={() => setOpenSection(BUILDER_STEPS[Math.max(0, stepIdx - 1)].id)}
                  >
                    <ArrowLeft className="h-4 w-4" /> Back
                  </Button>
                  {stepIdx < BUILDER_STEPS.length - 1 ? (
                    <Button
                      variant="primary"
                      size="md"
                      className="min-w-0"
                      title={`Continue to ${BUILDER_STEPS[stepIdx + 1].label}`}
                      onClick={() => setOpenSection(BUILDER_STEPS[Math.min(BUILDER_STEPS.length - 1, stepIdx + 1)].id)}
                    >
                      {/* a long step name must shorten, not push the button off a narrow column */}
                      <span className="truncate">
                        <span className="hidden sm:inline">Continue to </span>
                        <span className="sm:hidden">Next: </span>
                        {BUILDER_STEPS[stepIdx + 1].label}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </Button>
                  ) : (
                    // last step: one action (Save and Download also sit in the toolbar above)
                    <Button variant="primary" size="md" loading={downloading} onClick={downloadPdf}>
                      {!downloading && <Download className="h-4 w-4" />} Download PDF
                    </Button>
                  )}
                </div>
              </div>

              {/* Right Column: Scaled Full-Page A4 Live Preview + Change Template */}
              {/* min-w-0: the 794px A4 sheet inside is scaled down, but its unscaled width must not stretch this grid
                  column past a phone or tablet screen */}
              <div className={`min-h-0 min-w-0 @5xl:sticky @5xl:top-6 @5xl:h-[min(calc(100vh-3rem),900px)] ${mobilePane === "edit" ? "hidden @5xl:block" : ""}`}>
                <div className="flex h-full min-w-0 flex-col rounded-2xl border border-border bg-surface-2/70 p-3">
                  <div className="mb-2 flex shrink-0 items-center justify-between gap-2 text-[11px] text-muted">
                    <span className="font-medium text-body">
                      {previewHasContent ? "Live A4 preview" : "Sample A4 preview"}
                    </span>
                    <div className="flex items-center gap-2">
                      <span>
                        {health ? `~${health.estPages} ${health.estPages === 1 ? "page" : "pages"}` : "A4 ATS-safe"}
                      </span>
                      <button
                        type="button"
                        onClick={() => openPreviewInNewTab(previewResume, template, !previewHasContent)}
                        title="Open full-size A4 preview in a new tab"
                        className="focus-ring inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-foreground/50"
                      >
                        <ExternalLink className="h-3 w-3" /> New tab
                      </button>
                    </div>
                  </div>

                  <div className="relative min-h-0 flex-1 overflow-hidden">
                    <ScaledA4Preview resume={previewResume} template={template} dimmed={!previewHasContent} />
                    <div className="absolute right-3 bottom-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openPreviewInNewTab(previewResume, template, !previewHasContent)}
                        title="Open preview in new tab"
                        aria-label="Open preview in new tab"
                        className="focus-ring flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition hover:scale-105 hover:bg-surface-2"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomOpen(true)}
                        title="Open full-size A4 preview"
                        aria-label="Open full-size A4 preview"
                        className="focus-ring flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition hover:scale-105 hover:bg-surface-2"
                      >
                        <ZoomIn className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Change Template Bar */}
                  <div className="mt-2.5 shrink-0 space-y-1.5">
                    <p className="text-center text-[11px] font-medium text-muted">Change template</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {RESUME_TEMPLATES.map((t) => {
                        const active = template === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => selectTemplate(t.id)}
                            className={`focus-ring cursor-pointer rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${active
                              ? "border-accent bg-accent text-[var(--accent-fg)]"
                              : "border-border bg-surface text-muted hover:text-foreground"
                              }`}
                          >
                            {t.name.split(" ")[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Full-Size A4 Preview Zoom Modal */}
            {zoomOpen && (
              <Portal>
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 backdrop-blur-xs sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-label="Full-size A4 resume preview"
                onClick={() => setZoomOpen(false)}
              >
                <div
                  className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="shrink-0 space-y-2.5 border-b border-border px-3.5 py-3 sm:px-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold">
                        {previewHasContent ? "Full-size A4 preview" : "Sample preview (edit Step 1 to replace)"}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openPreviewInNewTab(previewResume, template, !previewHasContent)}
                          className="!px-2.5"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">New tab</span>
                        </Button>
                        <Button size="sm" variant="primary" loading={downloading} onClick={downloadPdf}>
                          <Download className="h-3.5 w-3.5" />
                          <span className="sm:hidden">PDF</span>
                          <span className="hidden sm:inline">{isPublic ? "Download PDF" : "Save & Download PDF"}</span>
                        </Button>
                        <button
                          type="button"
                          onClick={() => setZoomOpen(false)}
                          aria-label="Close preview"
                          className="focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-foreground"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {RESUME_TEMPLATES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => selectTemplate(t.id)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                            template === t.id
                              ? "bg-accent text-[var(--accent-fg)]"
                              : "bg-surface-2 text-muted hover:text-foreground"
                          }`}
                        >
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto bg-surface-2 p-2.5 sm:p-6">
                    <ScaledA4Preview
                      resume={previewResume}
                      template={template}
                      dimmed={!previewHasContent}
                      className="mx-auto w-full max-w-[794px]"
                    />
                  </div>
                </div>
              </div>
              </Portal>
            )}
          </>
        );
      })()}

      {/* Industry-standard Login/Signup Gate Modal for Public Visitors */}
      {gateReason && (
      <Portal>
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="builder-gate-title"
        >
          <div className="card relative w-full max-w-md space-y-4 p-6 shadow-xl">
            <button
              type="button"
              onClick={() => setGateReason(null)}
              aria-label="Close"
              className="focus-ring absolute top-4 right-4 rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <Lock className="h-5 w-5" />
            </div>

            <div>
              <h3 id="builder-gate-title" className="text-lg font-semibold">
                Create a free account to continue
              </h3>
              <p className="mt-1 text-sm text-muted">{gateReason}</p>
            </div>

            <ul className="space-y-2 rounded-xl bg-surface-2/70 p-3.5 text-xs">
              {[
                "Your current resume draft is saved in this browser and restores automatically.",
                "Download clean, ATS-readable PDFs across all 3 templates.",
                "Get your 0–100 Market Score, AI deep review, and tailored resumes per job.",
              ].map((pt) => (
                <li key={pt} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-col gap-2.5 pt-1">
              <Link href={`/signup?next=${RESTORE_NEXT}`} className={buttonClass("primary", "lg", "w-full")}>
                Sign up free &amp; continue <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href={`/login?next=${RESTORE_NEXT}`} className={buttonClass("secondary", "md", "w-full")}>
                I already have an account (Log in)
              </Link>
            </div>
          </div>
        </div>
      </Portal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ helpers */
function TemplateThumbnail({ id }: { id: ResumeTemplateId }) {
  const accent = id === "modern";
  const compact = id === "compact";
  return (
    <div className="flex h-12 w-10 shrink-0 flex-col justify-between rounded border border-neutral-300 bg-white p-1.5">
      <div className={accent ? "border-l-2 border-blue-700 pl-1" : compact ? "" : "flex flex-col items-center"}>
        <div className={`h-1 rounded bg-neutral-800 ${compact ? "w-6" : "w-5"}`} />
        <div className={`mt-0.5 h-0.5 rounded ${accent ? "w-4 bg-blue-600" : "w-6 bg-neutral-400"}`} />
      </div>
      <div className="space-y-1">
        <div className={`h-0.5 w-full rounded ${accent ? "bg-blue-200" : "bg-neutral-300"}`} />
        <div className="h-0.5 w-5/6 rounded bg-neutral-200" />
        <div className={`h-0.5 w-full rounded ${accent ? "bg-blue-200" : "bg-neutral-300"}`} />
        <div className="h-0.5 w-4/5 rounded bg-neutral-200" />
        {compact && <div className="h-0.5 w-3/4 rounded bg-neutral-200" />}
      </div>
    </div>
  );
}

function Field({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="block text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

function BulletList({
  keyPrefix,
  bullets,
  placeholder,
  addLabel = "Add bullet",
  checkImpact = true,
  isPublic = false,
  aiBulletKey = null,
  metricHints = {},
  onImprove,
  onChange,
}: {
  keyPrefix: string;
  bullets: string[];
  placeholder: string;
  addLabel?: string;
  checkImpact?: boolean;
  isPublic?: boolean;
  aiBulletKey?: string | null;
  metricHints?: Record<string, string>;
  onImprove?: (idx: number, current: string) => void;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      {bullets.map((b, idx) => {
        const key = `${keyPrefix}-${idx}`;
        const busy = aiBulletKey === key;
        const trimmed = b.trim();
        const weak = checkImpact && trimmed.length > 8 && WEAK_START.test(trimmed);
        const noMetric = checkImpact && trimmed.length > 20 && !HAS_NUMBER.test(trimmed);
        const hint = metricHints[key];
        return (
          <div key={idx} className="space-y-1">
            <div className="flex items-start gap-1.5">
              <textarea
                rows={2}
                className={`${INPUT} min-h-[42px] py-1.5`}
                value={b}
                placeholder={placeholder}
                onChange={(e) => onChange(replaceAt(bullets, idx, e.target.value))}
              />
              <div className="flex shrink-0 flex-col gap-1">
                {onImprove && (
                  <button
                    type="button"
                    disabled={busy}
                    title={isPublic ? "Sign in to rewrite bullet with AI" : "Improve bullet with AI (1 spark)"}
                    aria-label="Improve bullet with AI"
                    onClick={() => onImprove(idx, b)}
                    className="focus-ring inline-flex items-center justify-center rounded-lg border border-border p-1.5 text-accent transition hover:bg-surface-2 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  </button>
                )}
                <IconBtn title="Remove line" onClick={() => onChange(removeAt(bullets, idx))}>
                  <Trash2 className="h-4 w-4" />
                </IconBtn>
              </div>
            </div>
            {hint && (
              <p className="text-[11px] font-medium text-accent">
                Add metric if you know it: {hint}
              </p>
            )}
            {(weak || noMetric) && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                {weak
                  ? "Tip: Start with a strong action verb (Built, Led, Reduced) instead of passive phrasing."
                  : "Tip: Add a number or outcome (%, users, latency, revenue) to boost your Impact score."}
              </p>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        onClick={() => onChange([...bullets, ""])}
      >
        <Plus className="h-3.5 w-3.5" /> {addLabel}
      </button>
    </div>
  );
}

function ItemActions({
  index,
  total,
  onMove,
  onRemove,
}: {
  index: number;
  total: number;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <IconBtn title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
        <ArrowUp className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn title="Move down" disabled={index >= total - 1} onClick={() => onMove(1)}>
        <ArrowDown className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn title="Delete" onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5" />
      </IconBtn>
    </div>
  );
}

function IconBtn({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className="focus-ring rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-35"
    >
      {children}
    </button>
  );
}

function replaceAt<T>(list: T[], index: number, item: T): T[] {
  return list.map((x, i) => (i === index ? item : x));
}

function removeAt<T>(list: T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
