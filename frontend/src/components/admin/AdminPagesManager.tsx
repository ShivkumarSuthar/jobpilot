"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { getUrlParam, setUrlParam, useUrlParam, useUrlText } from "@/lib/useUrlParam";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Info,
  Plus,
  Search,
  SearchCheck,
  Share2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, EmptyState, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { CMS_EDIT_PAGE_EVENT, consumePendingCmsPageId } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { CmsPage, SeoGlobalConfig, SeoIssue } from "@/lib/types";
import { Select } from "@/components/Select";
import { SortTh, useClientSort } from "./TableKit";

const INPUT =
  "focus-ring h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm transition placeholder:text-muted focus:border-accent";

const SCHEMA_TYPES = ["", "WebPage", "Article", "ContactPage", "FAQPage", "SoftwareApplication", "Product"];

type EditorTab = "content" | "seo" | "preview";
type PageFilter = "all" | "published" | "draft" | "noindex" | "issues";
const PAGE_FILTERS: readonly PageFilter[] = ["all", "published", "draft", "noindex", "issues"];
const EDITOR_TABS: readonly EditorTab[] = ["content", "seo", "preview"];

type PageDraft = {
  id?: number;
  is_builtin: boolean;
  builtin_key: string | null;
  original_slug: string;
  original_status: "draft" | "published";
  title: string;
  slug: string;
  excerpt: string;
  content_html: string;
  status: "draft" | "published";
  is_public: boolean;
  seo_title: string;
  meta_description: string;
  focus_keyword: string;
  canonical_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  og_title: string;
  og_description: string;
  og_image: string;
  og_image_alt: string;
  schema_type: string;
  schema_json: string;
  create_redirect_on_slug_change: boolean;
};

function toDraft(p: CmsPage): PageDraft {
  return {
    id: p.id,
    is_builtin: p.is_builtin,
    builtin_key: p.builtin_key,
    original_slug: p.slug,
    original_status: p.status,
    title: p.title,
    slug: p.slug,
    excerpt: p.excerpt,
    content_html: p.content_html,
    status: p.status,
    is_public: p.is_public,
    seo_title: p.seo_title,
    meta_description: p.meta_description,
    focus_keyword: p.focus_keyword,
    canonical_url: p.canonical_url,
    robots_index: p.robots_index,
    robots_follow: p.robots_follow,
    og_title: p.og_title,
    og_description: p.og_description,
    og_image: p.og_image,
    og_image_alt: p.og_image_alt,
    schema_type: p.schema_type,
    schema_json: p.schema_json,
    create_redirect_on_slug_change: true,
  };
}

function emptyDraft(): PageDraft {
  return {
    is_builtin: false,
    builtin_key: null,
    original_slug: "",
    original_status: "draft",
    title: "",
    slug: "",
    excerpt: "",
    content_html: "<h1>New Page Title</h1>\n<p>Write clear, helpful content for visitors and search engines.</p>",
    status: "draft",
    is_public: true,
    seo_title: "",
    meta_description: "",
    focus_keyword: "",
    canonical_url: "",
    robots_index: true,
    robots_follow: true,
    og_title: "",
    og_description: "",
    og_image: "",
    og_image_alt: "",
    schema_type: "WebPage",
    schema_json: "",
    create_redirect_on_slug_change: true,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeClientSlug(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/[^a-z0-9/_-]+/g, "-").replace(/^-+|-+$/g, "");
  return s ? `/${s.replace(/^\/+/, "")}` : "";
}

function SeverityBadge({ sev }: { sev: SeoIssue["severity"] }) {
  if (sev === "critical") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger">
        <AlertCircle className="h-3 w-3" /> Critical
      </span>
    );
  }
  if (sev === "warning") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
        <AlertTriangle className="h-3 w-3" /> Warning
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
      <Info className="h-3 w-3" /> Recommendation
    </span>
  );
}

export function AdminPagesManager() {
  const [pages, setPages] = useState<CmsPage[] | null>(null);
  const [globalSeo, setGlobalSeo] = useState<SeoGlobalConfig | null>(null);
  const [draft, setDraft] = useState<PageDraft | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>("content");
  // search, filter and the open page editor live in the address: /admin/pages?filter=issues&edit=7&tab=seo
  const [search, setSearch] = useUrlText("q");
  const [filter, setFilter] = useUrlParam<PageFilter>("filter", "all", PAGE_FILTERS);
  const [saving, setSaving] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setError(null);
    try {
      const [pRes, gRes] = await Promise.all([api.admin.cmsPages(), api.admin.seoGlobal()]);
      setPages(pRes.pages);
      setGlobalSeo(gRes);
      return pRes.pages;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load pages");
      return null;
    }
  }, []);

  const editRestored = useRef(false);
  useEffect(() => {
    load().then((loaded) => {
      const pendingId = consumePendingCmsPageId();
      if (pendingId && loaded) {
        const found = loaded.find((p) => p.id === pendingId);
        if (found) {
          setDraft(toDraft(found));
          setEditorTab("seo");
        }
      } else if (loaded) {
        // ?edit=<id> (or ?edit=new) reopens that editor after a refresh or from a shared link
        const want = getUrlParam("edit");
        const found = want ? loaded.find((p) => String(p.id) === want) : undefined;
        const tab = getUrlParam("tab") as EditorTab;
        if (found || want === "new") {
          setDraft(found ? toDraft(found) : emptyDraft());
          setEditorTab(EDITOR_TABS.includes(tab) ? tab : "content");
        }
      }
      editRestored.current = true;
    });
  }, [load]);
  useAdminRefresh(load);

  const editKey = draft ? (draft.id ? String(draft.id) : "new") : "";
  useEffect(() => {
    if (!editRestored.current) return;
    setUrlParam("edit", editKey || null);
    setUrlParam("tab", editKey && editorTab !== "content" ? editorTab : null);
  }, [editKey, editorTab]);

  useEffect(() => {
    const onJump = (e: Event) => {
      const detail = (e as CustomEvent<{ pageId: number; initialTab?: EditorTab }>).detail;
      if (!detail?.pageId) return;
      consumePendingCmsPageId();
      const target = pages?.find((p) => p.id === detail.pageId);
      if (target) {
        setDraft(toDraft(target));
        setEditorTab(detail.initialTab === "content" ? "content" : detail.initialTab === "seo" ? "seo" : "preview");
      } else {
        api.admin.cmsPage(detail.pageId).then((p) => {
          setDraft(toDraft(p));
          setEditorTab(detail.initialTab === "content" ? "content" : detail.initialTab === "seo" ? "seo" : "preview");
        }).catch(() => { /* ignore */ });
      }
    };
    window.addEventListener(CMS_EDIT_PAGE_EVENT, onJump);
    return () => window.removeEventListener(CMS_EDIT_PAGE_EVENT, onJump);
  }, [pages]);

  const filtered = useMemo(() => {
    if (!pages) return [];
    const q = search.trim().toLowerCase();
    return pages.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q) && !p.slug.toLowerCase().includes(q)) return false;
      if (filter === "published" && p.status !== "published") return false;
      if (filter === "draft" && p.status !== "draft") return false;
      if (filter === "noindex" && p.robots_index) return false;
      if (filter === "issues") {
        const c = p.audit?.counts;
        if (!c || (c.critical === 0 && c.warning === 0)) return false;
      }
      return true;
    });
  }, [pages, search, filter]);
  const pageSort = useClientSort(
    filtered,
    { title: (p) => p.title.toLowerCase(), updated: (p) => Date.parse(p.updated_at) },
    "updated",
  );

  const currentAuditPage = useMemo(() => {
    if (!draft?.id || !pages) return null;
    return pages.find((p) => p.id === draft.id) ?? null;
  }, [draft, pages]);

  const previewMeta = useMemo(() => {
    if (!draft) return null;
    const base = globalSeo?.resolved_base_url || "http://localhost:3000";
    const brand = globalSeo?.brand_name || "ApplyAlter";
    const slug = draft.slug || "/";
    const fallbackTitle =
      slug === "/" ? (globalSeo?.default_title || brand) : draft.title ? `${draft.title} · ${brand}` : (globalSeo?.default_title || brand);
    const title = draft.seo_title.trim() || fallbackTitle;
    const stripped = stripTags(draft.content_html);
    const genDesc = draft.excerpt.trim() || (stripped.length > 160 ? `${stripped.slice(0, 157)}...` : stripped);
    const description = draft.meta_description.trim() || genDesc || globalSeo?.default_description || "";
    const canonicalRaw = draft.canonical_url.trim();
    const canonical = canonicalRaw
      ? canonicalRaw.startsWith("/") ? `${base}${canonicalRaw}` : canonicalRaw
      : slug === "/" ? `${base}/` : `${base}${slug}`;
    const ogTitle = draft.og_title.trim() || title;
    const ogDescription = draft.og_description.trim() || description;
    // Same rule as the backend (cms_seo.resolve_effective_seo): own image, else the brand image on the home page,
    // else a card generated from this page's title by the /og-image route.
    const ownImage = draft.og_image.trim();
    const ogAuto = !ownImage && slug !== "/";
    const ogImgRaw = ownImage || (ogAuto ? `/og-image?page=${encodeURIComponent(slug)}` : globalSeo?.default_og_image || "/opengraph-image");
    const ogImage = ogImgRaw.startsWith("/") ? `${base}${ogImgRaw}` : ogImgRaw;
    // Shown in the admin itself, so a site-relative path works on any host (dev included).
    const ogImageSrc = ogImgRaw;
    const ogImageAlt =
      draft.og_image_alt.trim() || (ogAuto ? `${brand}: ${draft.title || title}` : globalSeo?.default_og_image_alt || title);
    let host = base;
    try {
      host = new URL(canonical).host;
    } catch {
      /* fallback */
    }
    return {
      title,
      description,
      canonical,
      host,
      ogTitle,
      ogDescription,
      ogImage,
      ogImageSrc,
      ogAuto,
      ogImageAlt,
      fallbacks: {
        title: !draft.seo_title.trim(),
        description: !draft.meta_description.trim(),
        canonical: !draft.canonical_url.trim(),
        ogImage: !draft.og_image.trim(),
      },
    };
  }, [draft, globalSeo]);

  async function save(statusOverride?: "draft" | "published") {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...draft,
        status: statusOverride ?? draft.status,
      };
      const saved = draft.id
        ? await api.admin.updateCmsPage(draft.id, payload)
        : await api.admin.createCmsPage(payload);
      toast(saved.slug_changed ? `Saved & created 301 redirect from ${saved.slug_changed.from}` : "Page saved & validated");
      await load();
      setDraft(toDraft(saved));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to save page";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function runAudit() {
    if (!draft?.id) return;
    setAuditing(true);
    try {
      await api.admin.auditCmsPage(draft.id);
      await load();
      toast("SEO validation complete");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Audit failed", "error");
    } finally {
      setAuditing(false);
    }
  }

  async function quickTogglePublish(p: CmsPage) {
    const next = p.status === "published" ? "draft" : "published";
    if (p.is_builtin && next === "draft") {
      const ok = await swalConfirm({
        title: `Unpublish built-in page "${p.slug}"?`,
        text: "Unpublishing removes it from sitemap.xml. Built-in routes stay protected from deletion.",
        confirmText: "Set as Draft",
        icon: "warning",
      });
      if (!ok) return;
    }
    try {
      await api.admin.updateCmsPage(p.id, { ...p, status: next });
      toast(`${p.title} is now ${next}`);
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "error");
    }
  }

  async function removePage(p: CmsPage) {
    const ok = await swalConfirm({
      title: `Delete "${p.title}"?`,
      text: `This permanently deletes ${p.slug}. Consider creating a redirect in SEO Management if visitors or search engines already linked to it.`,
      confirmText: "Delete page",
      icon: "warning",
    });
    if (!ok) return;
    try {
      await api.admin.deleteCmsPage(p.id);
      toast("Page deleted");
      if (draft?.id === p.id) setDraft(null);
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Delete failed", "error");
    }
  }

  if (draft) {
    const slugChanged = !draft.is_builtin && draft.id && draft.original_status === "published" && draft.slug.trim() !== draft.original_slug;
    const audit = currentAuditPage?.audit;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* phones: back link above the title, so the title gets the full width */}
          <div className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
            <Button size="sm" variant="ghost" className="-ml-3 sm:ml-0" onClick={() => { setDraft(null); setError(null); }}>
              <ArrowLeft className="h-4 w-4" /> All Pages
            </Button>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">{draft.id ? draft.title || "Edit Page" : "Create New Page"}</h2>
              <p className="text-xs text-muted">
                <code>{draft.slug || "/new-page"}</code> · {draft.status === "published" ? "Published" : "Draft"}
                {draft.is_builtin ? " · Built-in route" : " · Custom CMS page"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {draft.id && draft.status === "published" && (
              <a
                href={draft.slug}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium transition hover:bg-surface-2"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open live
              </a>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => save(draft.status === "published" ? "draft" : "published")}
              loading={saving}
            >
              {draft.status === "published" ? "Unpublish to Draft" : "Publish"}
            </Button>
            <Button size="sm" variant="primary" onClick={() => save()} loading={saving}>
              <Check className="h-3.5 w-3.5" /> Save &amp; Validate
            </Button>
          </div>
        </div>

        <ErrorBox message={error} />

        {slugChanged && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
            <span>
              Published URL changed from <code>{draft.original_slug}</code> to <code>{draft.slug}</code>.
            </span>
            <label className="inline-flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={draft.create_redirect_on_slug_change}
                onChange={(e) => setDraft({ ...draft, create_redirect_on_slug_change: e.target.checked })}
              />
              Create automatic 301 redirect from old URL
            </label>
          </div>
        )}

        {/* three equal tabs on phones (the row ran off a 320px screen), a plain row from sm up */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-border pb-2 sm:flex sm:gap-2">
          {[
            { id: "content" as const, label: "Page Content", icon: FileText },
            { id: "seo" as const, label: "SEO Settings", icon: SearchCheck },
            { id: "preview" as const, label: "Preview & Audit", icon: Eye },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setEditorTab(t.id)}
              className={`focus-ring inline-flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-xs font-medium transition sm:min-h-0 sm:flex-row sm:gap-2 sm:px-3.5 sm:text-sm ${
                editorTab === t.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              <t.icon className="h-4 w-4 shrink-0" />
              {t.label}
              {t.id === "preview" && audit && audit.counts.critical + audit.counts.warning > 0 && (
                <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold">
                  {audit.counts.critical + audit.counts.warning}
                </span>
              )}
            </button>
          ))}
        </div>

        {editorTab === "content" && (
          <Card>
            <SectionTitle icon={<FileText className="h-4 w-4" />}>Page Content &amp; Status</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Page Title</span>
                <input
                  className={INPUT}
                  value={draft.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    setDraft((d) =>
                      d
                        ? {
                            ...d,
                            title,
                            slug:
                              !d.id && !d.is_builtin && (!d.slug || d.slug === normalizeClientSlug(d.title))
                                ? normalizeClientSlug(title)
                                : d.slug,
                          }
                        : d,
                    );
                  }}
                  placeholder="e.g. ATS Resume Guide for Freshers"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">URL Slug</span>
                <input
                  className={INPUT}
                  value={draft.slug}
                  disabled={draft.is_builtin}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  placeholder="/ats-resume-guide"
                />
                <span className="block text-xs text-muted">
                  {draft.is_builtin ? "Built-in application route slug is locked." : "Lowercase path starting with /, e.g. /career-guide"}
                </span>
              </label>

              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Publication Status</span>
                <Select
                  className={INPUT}
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as "draft" | "published" })}
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft (hidden from visitors &amp; sitemap)</option>
                </Select>
              </label>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.is_public}
                    onChange={(e) => setDraft({ ...draft, is_public: e.target.checked })}
                  />
                  Publicly accessible (uncheck for private/internal)
                </label>
              </div>

              <label className="block space-y-1.5 col-span-full">
                <span className="block text-sm font-medium">Excerpt / Summary</span>
                <textarea
                  className={`${INPUT} h-auto min-h-20 py-2`}
                  value={draft.excerpt}
                  maxLength={500}
                  onChange={(e) => setDraft({ ...draft, excerpt: e.target.value })}
                  placeholder="Short summary used as fallback meta description when empty."
                />
              </label>

              <div className="col-span-full">
                <span className="mb-1.5 block text-sm font-medium">
                  {draft.is_builtin ? "Optional Supplemental Notes (Built-in React Page)" : "Page Body HTML"}
                </span>
                {draft.is_builtin ? (
                  <p className="rounded-xl border border-border bg-surface-2/40 p-4 text-sm text-muted">
                    This route renders a built-in interactive ApplyAlter React template (<code>{draft.slug}</code>).
                    Use the <b>SEO Settings</b> tab to manage its SEO title, meta description, canonical URL, Open Graph
                    metadata, robots indexing, and structured data without altering the frontend design.
                  </p>
                ) : (
                  <>
                    <textarea
                      className={`${INPUT} h-auto min-h-64 py-2 font-mono text-xs`}
                      value={draft.content_html}
                      onChange={(e) => setDraft({ ...draft, content_html: e.target.value })}
                      placeholder="<h2>Overview</h2>\n<p>Page content...</p>"
                    />
                    <span className="mt-1 block text-xs text-muted">
                      Tip: The Page Title automatically renders as the page&apos;s primary <code>&lt;h1&gt;</code>; use{" "}
                      <code>&lt;h2&gt;</code>/<code>&lt;h3&gt;</code>, include descriptive <code>alt</code> text on images,
                      and use relative internal links (<code>/resume-builder</code>).
                    </span>
                  </>
                )}
              </div>
            </div>
          </Card>
        )}

        {editorTab === "seo" && previewMeta && (
          <div className="grid gap-6 xl:grid-cols-[1.2fr_0.9fr]">
            <div className="space-y-6">
              <Card>
                <SectionTitle icon={<Search className="h-4 w-4" />}>Basic SEO</SectionTitle>
                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="flex items-center justify-between text-sm font-medium">
                      <span>SEO Title</span>
                      <span className={`text-xs tabular-nums ${draft.seo_title.length > 60 ? "text-warning" : "text-muted"}`}>
                        {draft.seo_title.length} / 60 chars {previewMeta.fallbacks.title && "· using fallback"}
                      </span>
                    </span>
                    <input
                      className={INPUT}
                      value={draft.seo_title}
                      maxLength={160}
                      placeholder={previewMeta.title}
                      onChange={(e) => setDraft({ ...draft, seo_title: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="flex items-center justify-between text-sm font-medium">
                      <span>Meta Description</span>
                      <span className={`text-xs tabular-nums ${draft.meta_description.length > 160 ? "text-warning" : "text-muted"}`}>
                        {draft.meta_description.length} / 160 chars {previewMeta.fallbacks.description && "· using fallback"}
                      </span>
                    </span>
                    <textarea
                      className={`${INPUT} h-auto min-h-24 py-2`}
                      value={draft.meta_description}
                      maxLength={320}
                      placeholder={previewMeta.description}
                      onChange={(e) => setDraft({ ...draft, meta_description: e.target.value })}
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">URL Slug</span>
                      <input
                        className={INPUT}
                        value={draft.slug}
                        disabled={draft.is_builtin}
                        onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">Focus Keyword (editorial guidance)</span>
                      <input
                        className={INPUT}
                        value={draft.focus_keyword}
                        maxLength={100}
                        placeholder="e.g. ATS resume builder India"
                        onChange={(e) => setDraft({ ...draft, focus_keyword: e.target.value })}
                      />
                    </label>
                  </div>
                </div>
              </Card>

              <Card>
                <SectionTitle icon={<Globe className="h-4 w-4" />}>Advanced SEO &amp; Social Metadata</SectionTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 sm:col-span-2">
                    <span className="flex items-center justify-between text-sm font-medium">
                      <span>Canonical URL Override (optional)</span>
                      {previewMeta.fallbacks.canonical && <span className="text-xs text-muted">Auto: {previewMeta.canonical}</span>}
                    </span>
                    <input
                      className={INPUT}
                      value={draft.canonical_url}
                      placeholder={previewMeta.canonical}
                      onChange={(e) => setDraft({ ...draft, canonical_url: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Robots Index</span>
                    <Select
                      className={INPUT}
                      value={draft.robots_index ? "index" : "noindex"}
                      onChange={(e) => setDraft({ ...draft, robots_index: e.target.value === "index" })}
                    >
                      <option value="index">index (eligible for search &amp; sitemap)</option>
                      <option value="noindex">noindex (excluded from search &amp; sitemap)</option>
                    </Select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Robots Follow</span>
                    <Select
                      className={INPUT}
                      value={draft.robots_follow ? "follow" : "nofollow"}
                      onChange={(e) => setDraft({ ...draft, robots_follow: e.target.value === "follow" })}
                    >
                      <option value="follow">follow links</option>
                      <option value="nofollow">nofollow</option>
                    </Select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Open Graph Title</span>
                    <input
                      className={INPUT}
                      value={draft.og_title}
                      maxLength={160}
                      placeholder={previewMeta.title}
                      onChange={(e) => setDraft({ ...draft, og_title: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Structured Data Schema</span>
                    <Select
                      className={INPUT}
                      value={draft.schema_type}
                      onChange={(e) => setDraft({ ...draft, schema_type: e.target.value })}
                    >
                      {SCHEMA_TYPES.map((st) => (
                        <option key={st || "none"} value={st}>{st || "None"}</option>
                      ))}
                    </Select>
                  </label>

                  <label className="block space-y-1.5 sm:col-span-2">
                    <span className="block text-sm font-medium">Open Graph Description</span>
                    <textarea
                      className={`${INPUT} h-auto min-h-20 py-2`}
                      value={draft.og_description}
                      maxLength={320}
                      placeholder={previewMeta.description}
                      onChange={(e) => setDraft({ ...draft, og_description: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Open Graph Image URL</span>
                    <input
                      className={INPUT}
                      value={draft.og_image}
                      placeholder={draft.slug && draft.slug !== "/" ? "Blank = auto-generated card with the page title" : globalSeo?.default_og_image || "/opengraph-image"}
                      onChange={(e) => setDraft({ ...draft, og_image: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-sm font-medium">Social Image Alt Text</span>
                    <input
                      className={INPUT}
                      value={draft.og_image_alt}
                      maxLength={200}
                      placeholder={previewMeta.ogImageAlt}
                      onChange={(e) => setDraft({ ...draft, og_image_alt: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5 sm:col-span-2">
                    <span className="block text-sm font-medium">Optional Schema JSON Overrides (JSON object merged safely)</span>
                    <textarea
                      className={`${INPUT} h-auto min-h-24 py-2 font-mono text-xs`}
                      value={draft.schema_json}
                      placeholder='{"mainEntityOfPage": "https://..."}'
                      onChange={(e) => setDraft({ ...draft, schema_json: e.target.value })}
                    />
                  </label>
                </div>
              </Card>
            </div>

            <div className="space-y-6">
              <Card>
                <SectionTitle icon={<Search className="h-4 w-4" />}>Google Search Result Preview</SectionTitle>
                <div className="rounded-xl border border-border bg-background p-4">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <span className="gradient-accent flex h-5 w-5 items-center justify-center rounded-full text-white">
                      <Sparkles className="h-3 w-3" />
                    </span>
                    <div>
                      <p className="font-medium text-foreground">{globalSeo?.brand_name || "ApplyAlter"}</p>
                      <p className="truncate text-[11px]">{previewMeta.canonical}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-base leading-snug font-medium text-info">
                    {previewMeta.title}
                  </p>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted">
                    {previewMeta.description || "Add a meta description or excerpt to summarize this page."}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-muted">
                  <span>Robots: <code>{draft.robots_index && draft.status === "published" ? "index" : "noindex"}, {draft.robots_follow ? "follow" : "nofollow"}</code></span>
                  {draft.focus_keyword && <span>· Keyword: <code>{draft.focus_keyword}</code></span>}
                </div>
              </Card>

              <Card>
                <SectionTitle icon={<Share2 className="h-4 w-4" />}>Social Sharing Preview (Open Graph)</SectionTitle>
                <div className="overflow-hidden rounded-xl border border-border bg-surface-2/40">
                  <div className="relative aspect-[1200/630] border-b border-border bg-surface-2 text-xs text-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewMeta.ogImageSrc}
                      alt={previewMeta.ogImageAlt}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </div>
                  <p className="border-b border-border px-3.5 py-2 text-[11px] text-muted">
                    {previewMeta.ogAuto
                      ? "Auto-generated from the saved page title. Save and publish to see changes; add an image URL above to override."
                      : `Image: ${previewMeta.ogImage}`}
                  </p>
                  <div className="p-3.5">
                    <p className="text-[11px] font-medium text-muted uppercase">{previewMeta.host}</p>
                    <p className="mt-1 line-clamp-2 text-sm font-semibold">{previewMeta.ogTitle}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted">{previewMeta.ogDescription}</p>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}

        {editorTab === "preview" && (
          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <SectionTitle icon={<Eye className="h-4 w-4" />}>Content Preview</SectionTitle>
              {draft.is_builtin ? (
                <p className="text-sm text-muted">
                  Built-in page rendered at <code>{draft.slug}</code>. Save your metadata changes and open the live route
                  to inspect rendered metadata &amp; JSON-LD.
                </p>
              ) : (
                <article className="space-y-4">
                  <h1 className="text-2xl font-semibold tracking-tight">{draft.title || "Untitled Page"}</h1>
                  {draft.excerpt && <p className="text-sm text-muted">{draft.excerpt}</p>}
                  <div
                    className="legal space-y-4 border-t border-border pt-4 text-sm leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: draft.content_html || "<p>(Empty content)</p>" }}
                  />
                </article>
              )}
            </Card>

            <Card>
              <SectionTitle
                icon={<SearchCheck className="h-4 w-4" />}
                aside={
                  draft.id && (
                    <Button size="sm" variant="secondary" onClick={runAudit} loading={auditing}>
                      Run Audit
                    </Button>
                  )
                }
              >
                Page SEO Validation
              </SectionTitle>
              {!draft.id ? (
                <p className="text-sm text-muted">Save the page first to run validation checks.</p>
              ) : !audit ? (
                <p className="text-sm text-muted">Click Run Audit to validate this page.</p>
              ) : audit.issues.length === 0 ? (
                <div className="flex items-center gap-2 text-sm text-success">
                  <CheckCircle2 className="h-4 w-4" /> No issues detected on this page.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {audit.issues.map((iss, idx) => (
                    <li key={`${iss.code}-${idx}`} className="rounded-xl border border-border bg-surface-2/35 p-3 text-sm">
                      <SeverityBadge sev={iss.severity} />
                      <p className="mt-1.5">{iss.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-[14px]">
      <ErrorBox message={error} />

      <section className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 flex items-center gap-2 text-[16px] font-semibold text-[var(--ink)] min-[1440px]:text-[17px]">
            Pages
            {pages && <span className="rounded-full bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold tabular-nums">{pages.length}</span>}
          </h2>
          <div className="relative min-w-48 flex-1 sm:max-w-[260px]">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              className="focus-ring h-10 w-full rounded-[12px] bg-[var(--surface-2)] pr-3 pl-9 text-[14px] placeholder:text-[var(--muted)] dark:bg-[var(--surface-2)]"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or slug"
              aria-label="Search pages"
            />
          </div>
          <Select
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            aria-label="Filter pages"
            className={`focus-ring h-10 rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold ${
              filter !== "all" ? "border-[var(--green)] bg-[var(--mint)]" : "border-[var(--line)] bg-[var(--surface)]"
            }`}
          >
            <option value="all">All pages</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="noindex">Hidden from Google</option>
            <option value="issues">Has SEO issues</option>
          </Select>
          <span className="flex-1" />
          <Button size="sm" variant="primary" onClick={() => { setDraft(emptyDraft()); setEditorTab("content"); }}>
            <Plus className="h-3.5 w-3.5" /> New page
          </Button>
        </div>

        {!pages ? (
          <Skeleton className="mt-4 h-56 !rounded-xl" />
        ) : filtered.length === 0 ? (
          <div className="mt-4"><EmptyState title="No matching pages">Adjust your search filter or create a new page.</EmptyState></div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="rtable w-full min-w-[720px] text-[14px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[13px] text-[var(--grey)]">
                  <SortTh label="Title" col="title" firstAsc sort={pageSort.sort} onSort={pageSort.setSort} className="px-3 py-2.5 font-semibold" />
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <SortTh label="Updated" col="updated" sort={pageSort.sort} onSort={pageSort.setSort} className="px-3 py-2.5 font-semibold" />
                  <th className="px-3 py-2.5 font-semibold">SEO</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {pageSort.sorted.map((p) => {
                  const crit = p.audit?.counts.critical ?? 0;
                  const warn = p.audit?.counts.warning ?? 0;
                  return (
                    <tr key={p.id} className="border-b border-[var(--line)] align-middle last:border-0">
                      <td className="rt-main px-3 py-3.5">
                        <b className="font-semibold">{p.title}</b>
                        <span className="block truncate text-[13px] text-[var(--grey)]">
                          {p.slug}
                          {p.is_builtin ? " · Built-in" : ""}
                        </span>
                      </td>
                      <td data-label="Status" className="px-3 py-3.5 whitespace-nowrap">
                        <span
                          className={`rounded-full px-[9px] py-[3px] text-[12px] font-bold capitalize ${
                            p.status === "published" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
                          }`}
                        >
                          {p.status}
                        </span>
                        {!p.robots_index && (
                          <span className="ml-1.5 rounded-full bg-[var(--surface-2)] px-[9px] py-[3px] text-[12px] font-bold text-[var(--muted)] dark:bg-[var(--surface-2)]">
                            noindex
                          </span>
                        )}
                      </td>
                      <td data-label="Updated" className="px-3 py-3.5 whitespace-nowrap text-[13px] text-[var(--grey)]">
                        {new Date(p.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      </td>
                      <td data-label="SEO" className="px-3 py-3.5 whitespace-nowrap text-[13px]">
                        {crit > 0 ? (
                          <span className="font-semibold text-danger">{crit} critical</span>
                        ) : warn > 0 ? (
                          <span className="font-semibold text-warning">{warn} {warn === 1 ? "warning" : "warnings"}</span>
                        ) : (
                          <span className="text-[var(--grey)]">Good</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => quickTogglePublish(p)}>
                            {p.status === "published" ? "Unpublish" : "Publish"}
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => { setDraft(toDraft(p)); setEditorTab("content"); }}>
                            Edit
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => { setDraft(toDraft(p)); setEditorTab("seo"); }}>
                            SEO
                          </Button>
                          {!p.is_builtin && (
                            <AsyncButton swap
                              type="button"
                              onClick={() => removePage(p)}
                              title="Delete custom page"
                              aria-label="Delete custom page"
                              className="focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger"
                            >
                              <Trash2 className="h-4 w-4" />
                            </AsyncButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
