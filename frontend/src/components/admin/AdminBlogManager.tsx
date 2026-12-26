"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { getUrlParam, setUrlParam, useUrlParam, useUrlText } from "@/lib/useUrlParam";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, Eye, EyeOff, Image as ImageIcon, Info, Monitor, Newspaper, Plus, Search, Send, Smartphone, Sparkles, Trash2, Upload, Wand2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BlogArticleView } from "@/components/BlogArticleView";
import { TiptapBlogEditor } from "@/components/admin/TiptapBlogEditor";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, EmptyState, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { BlogAiTopic, CmsMediaItem, CmsPost, CmsPostFaq, SeoGlobalConfig } from "@/lib/types";
import { Select } from "@/components/Select";
import { BulkPill, RowBox, SelectAllBox, runEach, useSelection } from "./TableKit";

const INPUT =
  "focus-ring h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm transition placeholder:text-muted focus:border-accent";

type AdminBlogView = "list" | "ai-studio" | "media";
const BLOG_VIEWS: AdminBlogView[] = ["list", "ai-studio", "media"];
type PostEditorTab = "content" | "seo" | "faqs" | "preview";

type PostDraft = {
  id?: number;
  original_slug: string;
  original_status: "draft" | "published";
  title: string;
  slug: string;
  post_type: "blog" | "news";
  category: string;
  tags_text: string;
  excerpt: string;
  content_html: string;
  cover_image: string;
  cover_image_alt: string;
  author_name: string;
  featured: boolean;
  status: "draft" | "published";
  publish_at: string; // <input type="datetime-local"> value in the admin's time; "" = now, when published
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
  schema_type: "BlogPosting" | "NewsArticle";
  faqs: CmsPostFaq[];
  create_redirect_on_slug_change: boolean;
};

/** ISO time -> "YYYY-MM-DDTHH:mm" in the admin's own time zone, for <input type="datetime-local">. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

type PostState = "Draft" | "Scheduled" | "Published";
const POST_STATES: PostState[] = ["Draft", "Scheduled", "Published"];

/** Published with a future publish time = Scheduled: it goes live by itself at that time. */
function postState(p: Pick<CmsPost, "status" | "published_at">): PostState {
  if (p.status !== "published") return "Draft";
  return p.published_at && new Date(p.published_at).getTime() > Date.now() ? "Scheduled" : "Published";
}

const fmtDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—";

type SortKey = "title" | "category" | "state" | "published_at" | "updated_at";

function toDraft(p: CmsPost): PostDraft {
  return {
    id: p.id,
    original_slug: p.slug,
    original_status: p.status,
    title: p.title,
    slug: p.slug,
    post_type: p.post_type,
    category: p.category,
    tags_text: (p.tags || []).join(", "),
    excerpt: p.excerpt,
    content_html: p.content_html,
    cover_image: p.cover_image,
    cover_image_alt: p.cover_image_alt,
    author_name: p.author_name || "ApplyAlter Editorial",
    featured: p.featured,
    status: p.status,
    publish_at: toLocalInput(p.published_at),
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
    faqs: p.faqs || [],
    create_redirect_on_slug_change: true,
  };
}

function emptyDraft(overrides?: Partial<PostDraft>): PostDraft {
  return {
    original_slug: "",
    original_status: "draft",
    title: "",
    slug: "",
    post_type: "blog",
    category: "Career Guides",
    tags_text: "",
    excerpt: "",
    content_html: "",
    cover_image: "",
    cover_image_alt: "",
    author_name: "ApplyAlter Editorial",
    featured: false,
    status: "draft",
    publish_at: "",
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
    schema_type: "BlogPosting",
    faqs: [],
    create_redirect_on_slug_change: true,
    ...overrides,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

const toBlogSlug = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);

const sanitizeSlugChars = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 110);

const extractSlugFromUrlOrPath = (raw: string): string => {
  const trimmed = raw.trim();
  let path = trimmed;
  let isUrlOrPrefixed = false;
  if (/^https?:\/\//i.test(trimmed)) {
    isUrlOrPrefixed = true;
    try {
      path = new URL(trimmed).pathname;
    } catch {
      path = trimmed.replace(/^https?:\/\/[^/?#]*/i, "").split(/[?#]/)[0];
    }
  } else if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed)) {
    isUrlOrPrefixed = true;
    path = trimmed.replace(/^[a-z0-9.-]+\.[a-z]{2,}/i, "").split(/[?#]/)[0];
  } else if (/^(?:\/+blog\/+|blog\/+|\/+)/i.test(trimmed)) {
    isUrlOrPrefixed = true;
    path = trimmed.split(/[?#]/)[0];
  }
  if (!isUrlOrPrefixed) return raw;
  return sanitizeSlugChars(path.replace(/^(?:\/+blog\/+|blog\/+|\/+)/i, "").replace(/\/+$/, ""));
};

export function AdminBlogManager() {
  const [view, setView] = useUrlParam<AdminBlogView>("view", "list", BLOG_VIEWS);
  const [posts, setPosts] = useState<CmsPost[] | null>(null);
  const [categories, setCategories] = useState<string[]>([
    "Career Guides",
    "Resume Tips",
    "Interview Prep",
    "Hiring News",
    "Market Trends",
    "Product Updates",
  ]);
  const [globalSeo, setGlobalSeo] = useState<SeoGlobalConfig | null>(null);
  const [media, setMedia] = useState<CmsMediaItem[]>([]);

  // filter, search and the open post live in the address: /admin/blog?state=draft&q=resume&post=12
  const [stateRaw, setStateRaw] = useUrlText("state");
  const stateFilter: "all" | PostState = POST_STATES.find((x) => x.toLowerCase() === stateRaw) ?? "all";
  const setStateFilter = (v: "all" | PostState) => setStateRaw(v === "all" ? "" : v.toLowerCase());
  const [sortKey, setSortKey] = useState<SortKey>("updated_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [search, setSearch] = useUrlText("q");
  const [draft, setDraft] = useState<PostDraft | null>(null);
  const [editorTab, setEditorTab] = useState<PostEditorTab>("content");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
  const [saving, setSaving] = useState(false);
  const [seedingGuides, setSeedingGuides] = useState(false);
  const [extractingSeo, setExtractingSeo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // AI Topic & Prompt Studio state
  const [aiPostType, setAiPostType] = useState<"blog" | "news">("blog");
  const [aiAudience, setAiAudience] = useState("Job seekers & freshers in India");
  const [aiSeed, setAiSeed] = useState("");
  const [aiLoadingTopics, setAiLoadingTopics] = useState(false);
  const [aiTopics, setAiTopics] = useState<BlogAiTopic[]>([]);
  const [aiSourceNote, setAiSourceNote] = useState<string | null>(null);
  const [customTopicTitle, setCustomTopicTitle] = useState("");
  const [customFocusKw, setCustomFocusKw] = useState("");
  const [generatedPrompt, setGeneratedPrompt] = useState("");
  const [selectedTopic, setSelectedTopic] = useState<BlogAiTopic | null>(null);
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [writingDraft, setWritingDraft] = useState<string | null>(null);

  const coverFileRef = useRef<HTMLInputElement>(null);
  const mediaUploadRef = useRef<HTMLInputElement>(null);
  const [mediaUploading, setMediaUploading] = useState(false);
  const toast = useToast();

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [pRes, gRes, mRes] = await Promise.all([
        api.admin.blogPosts(),
        api.admin.seoGlobal(),
        api.admin.mediaList(),
      ]);
      setPosts(pRes.posts);
      if (pRes.categories?.length) setCategories(pRes.categories);
      setGlobalSeo(gRes);
      setMedia(mRes.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load Blog & News CMS");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  useAdminRefresh(loadAll);

  // ?post=<id> (or ?post=new) reopens that editor after a refresh or from a shared link
  const postRestored = useRef(false);
  useEffect(() => {
    if (postRestored.current || !posts) return;
    postRestored.current = true;
    const want = getUrlParam("post");
    const hit = want ? posts.find((p) => String(p.id) === want) : undefined;
    if (hit) setDraft(toDraft(hit));
    else if (want === "new") setDraft(emptyDraft());
  }, [posts]);
  const draftKey = draft ? (draft.id ? String(draft.id) : "new") : "";
  useEffect(() => {
    if (postRestored.current) setUrlParam("post", draftKey || null);
  }, [draftKey]);

  const sortedPosts = useMemo(() => {
    if (!posts) return [];
    const q = search.trim().toLowerCase();
    const rows = posts.filter((p) => {
      if (stateFilter !== "all" && postState(p) !== stateFilter) return false;
      return !q || p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    });
    const val = (p: CmsPost): string => (sortKey === "state" ? postState(p) : String(p[sortKey] ?? ""));
    rows.sort((x, y) => val(x).localeCompare(val(y), undefined, { sensitivity: "base" }) * (sortDir === "asc" ? 1 : -1));
    return rows;
  }, [posts, stateFilter, search, sortKey, sortDir]);

  const postSel = useSelection(sortedPosts, (p) => p.id);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  async function bulkPosts(key: string, done: string, rows: CmsPost[], fn: (p: CmsPost) => Promise<unknown>) {
    if (!rows.length) return;
    setBulkBusy(key);
    const failed = await runEach(rows, fn);
    setBulkBusy(null);
    await loadAll();
    toast(failed ? `${rows.length - failed} done, ${failed} failed.` : `${done} · ${rows.length}`, failed ? "error" : "success");
  }
  async function bulkDeletePosts() {
    const rows = postSel.picked;
    const ok = await swalConfirm({
      title: `Delete ${rows.length} ${rows.length === 1 ? "post" : "posts"}?`,
      text: "Their /blog pages are removed permanently.",
      confirmText: "Delete",
      icon: "warning",
    });
    if (!ok) return;
    if (draft && rows.some((p) => p.id === draft.id)) setDraft(null);
    await bulkPosts("delete", "Deleted", rows, (p) => api.admin.deleteBlogPost(p.id));
    postSel.clear();
  }
  async function bulkStatus(key: string, done: string, rows: CmsPost[], status: CmsPost["status"]) {
    if (!rows.length) return;
    setBulkBusy(key);
    try {
      const res = await api.admin.setBlogPostsStatus(rows.map((p) => p.id), status);
      toast(`${done} · ${res.updated}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't change the status", "error");
    } finally {
      setBulkBusy(null);
      await loadAll();
    }
  }
  const toPublish = postSel.picked.filter((p) => p.status !== "published");
  const toUnpublish = postSel.picked.filter((p) => p.status === "published");

  // Live SEO preview & checks for editor
  const liveSeo = useMemo(() => {
    if (!draft) return null;
    const base = globalSeo?.resolved_base_url || "https://applyalter.in";
    const brand = globalSeo?.brand_name || "ApplyAlter";
    const slugClean = sanitizeSlugChars(extractSlugFromUrlOrPath(draft.slug)) || toBlogSlug(draft.title) || "new-post";
    const title = draft.seo_title.trim() || (draft.title ? `${draft.title} | ${brand}` : globalSeo?.default_title || brand);
    const plain = stripTags(draft.content_html);
    const words = plain ? plain.split(/\s+/).length : 0;
    const autoDesc = draft.excerpt.trim() || (plain.length > 160 ? `${plain.slice(0, 157)}...` : plain);
    const desc = draft.meta_description.trim() || autoDesc || globalSeo?.default_description || "";
    const canonical = draft.canonical_url.trim() || `${base}/blog/${slugClean}`;
    const hasH1InBody = /<h1[\s>]/i.test(draft.content_html);
    const hasH2InBody = /<h2[\s>]/i.test(draft.content_html);
    const hasInternalLink = /href=["']\/[a-z0-9/_-]*["']/i.test(draft.content_html);
    const missingBodyImgAlt = /<img(?![^>]*alt=["'][^"']+["'])[^>]*>/i.test(draft.content_html);
    const kw = draft.focus_keyword.trim().toLowerCase();
    const kwInTitle = !kw || title.toLowerCase().includes(kw) || draft.title.toLowerCase().includes(kw);
    const kwInIntro = !kw || plain.slice(0, 500).toLowerCase().includes(kw);

    return {
      title,
      desc,
      canonical,
      slugClean,
      words,
      checks: [
        { ok: draft.seo_title.trim().length >= 25 && draft.seo_title.trim().length <= 65, label: `SEO Title length (${draft.seo_title.trim().length}/60 recommended)` },
        { ok: draft.meta_description.trim().length >= 80 && draft.meta_description.trim().length <= 160, label: `Meta Description length (${draft.meta_description.trim().length}/160 recommended)` },
        { ok: Boolean(draft.cover_image && draft.cover_image_alt.trim()), label: "Cover image & descriptive Alt text set" },
        { ok: !hasH1InBody && hasH2InBody, label: hasH1InBody ? "Remove duplicate H1 from body" : "Clean H2/H3 structure (single H1 from Title)" },
        { ok: !missingBodyImgAlt, label: "All inline images have Alt text" },
        { ok: hasInternalLink, label: "Includes internal link (e.g. /resume-builder or /resume-score)" },
        { ok: words >= 400, label: `Article depth (${words} words; 800+ recommended for guides)` },
        { ok: kwInTitle && kwInIntro, label: kw ? `Focus keyword "${kw}" in title & intro` : "Add a Focus Keyword for editorial guidance" },
      ],
    };
  }, [draft, globalSeo]);

  // Same rule as the backend (cms_blog.resolve_author): a matching name, or the default author for a generic byline.
  const previewAuthor = useMemo(() => {
    const authors = globalSeo?.authors || [];
    if (!draft || authors.length === 0) return null;
    const name = draft.author_name.trim().toLowerCase();
    const match = authors.find((a) => a.name.trim().toLowerCase() === name);
    if (match) return match;
    const brand = (globalSeo?.brand_name || "").trim().toLowerCase();
    const generic = new Set(["", "applyalter editorial", "applyalter", "applyalter team", brand, `${brand} editorial`, `${brand} team`]);
    return generic.has(name) ? authors[0] : null;
  }, [draft, globalSeo]);

  async function handleSavePost() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const cleanSlug = sanitizeSlugChars(extractSlugFromUrlOrPath(draft.slug)) || toBlogSlug(draft.title);
      const payload = {
        ...draft,
        slug: cleanSlug,
        // exact moment in UTC; empty = the backend uses "now" when the post is published
        published_at: draft.publish_at ? new Date(draft.publish_at).toISOString() : undefined,
        tags: draft.tags_text
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      };
      const saved = draft.id
        ? await api.admin.updateBlogPost(draft.id, payload)
        : await api.admin.createBlogPost(payload);
      toast(saved.slug_changed ? `Saved · 301 redirect created from ${saved.slug_changed.from}` : "Post saved");
      setDraft(toDraft(saved));
      await loadAll();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to save post";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePost(p: CmsPost) {
    const ok = await swalConfirm({
      title: `Delete "${p.title}"?`,
      text: `This removes /blog/${p.slug} permanently.`,
      confirmText: "Delete post",
      icon: "warning",
    });
    if (!ok) return;
    try {
      await api.admin.deleteBlogPost(p.id);
      toast("Post deleted");
      if (draft?.id === p.id) setDraft(null);
      await loadAll();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Delete failed", "error");
    }
  }

  async function handleAutoExtractSeo() {
    if (!draft) return;
    if (!draft.content_html.trim() && !draft.title.trim()) {
      toast("Paste article content into the editor first", "error");
      return;
    }
    setExtractingSeo(true);
    try {
      const res = await api.admin.aiExtractBlogSeo({
        content_html: draft.content_html,
        title: draft.title,
        post_type: draft.post_type,
      });
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              title: prev.title || res.title,
              slug: prev.slug || res.slug,
              excerpt: prev.excerpt || res.excerpt,
              seo_title: prev.seo_title || res.seo_title,
              meta_description: prev.meta_description || res.meta_description,
              faqs: prev.faqs.length > 0 ? prev.faqs : res.faqs,
            }
          : prev,
      );
      toast(`Extracted reading time (~${res.reading_time_min}m), SEO metadata & ${res.faqs.length} FAQ(s)`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "SEO extraction failed", "error");
    } finally {
      setExtractingSeo(false);
    }
  }

  async function handleUploadCover(file: File) {
    setUploadingCover(true);
    try {
      const alt = draft?.cover_image_alt.trim() || draft?.title.trim() || file.name.replace(/\.[^.]+$/, "");
      const saved = await api.admin.uploadMedia(file, alt);
      setDraft((d) => (d ? { ...d, cover_image: saved.url, cover_image_alt: d.cover_image_alt || alt } : d));
      setMedia((m) => [saved, ...m]);
      toast("Cover image uploaded");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed", "error");
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleGenerateTopics() {
    setAiLoadingTopics(true);
    setAiSourceNote(null);
    try {
      const res = await api.admin.aiBlogTopics({
        post_type: aiPostType,
        audience: aiAudience,
        seed_topic: aiSeed,
        count: 6,
      });
      setAiTopics(res.topics);
      if (res.source === "curated_template") {
        setAiSourceNote(res.note ? `Using curated SEO templates (${res.note})` : "Using curated SEO templates");
      } else {
        setAiSourceNote(`Live topics generated via ${res.provider?.toUpperCase() || "AI"}`);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Topic generation failed", "error");
    } finally {
      setAiLoadingTopics(false);
    }
  }

  async function handleSeedGuides() {
    setSeedingGuides(true);
    try {
      const res = await api.admin.seedStarterGuides();
      await loadAll();
      toast(
        res.created > 0
          ? `Published ${res.created} starter guide${res.created === 1 ? "" : "s"} (${res.skipped} already existed).`
          : "All 7 starter guides are already in your blog.",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to publish starter guides", "error");
    } finally {
      setSeedingGuides(false);
    }
  }

  async function handleBuildPrompt(topic: BlogAiTopic | null, overrideTitle?: string, overrideKw?: string) {
    setGeneratingPrompt(true);
    setSelectedTopic(topic);
    try {
      const res = await api.admin.aiBlogPrompt({
        title: overrideTitle || topic?.title || "",
        post_type: topic?.post_type || aiPostType,
        category: topic?.category || (aiPostType === "news" ? "Hiring News" : "Career Guides"),
        focus_keyword: overrideKw || topic?.focus_keyword || "",
        secondary_keywords: topic?.secondary_keywords || [],
        audience: aiAudience,
      });
      setGeneratedPrompt(res.prompt);
      toast("Master writing prompt generated");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Prompt build failed", "error");
    } finally {
      setGeneratingPrompt(false);
    }
  }

  /** Gemini writes the whole post; it is saved as a draft (never published) and opened in the editor. */
  async function handleWriteDraft(topic: BlogAiTopic | null, overrideTitle?: string, overrideKw?: string) {
    const title = (overrideTitle || topic?.title || "").trim();
    if (!title) return;
    setWritingDraft(title);
    setSelectedTopic(topic);
    try {
      const res = await api.admin.aiBlogDraft({
        title,
        slug: topic?.slug || "",
        post_type: topic?.post_type || aiPostType,
        category: topic?.category || (aiPostType === "news" ? "Hiring News" : "Career Guides"),
        focus_keyword: overrideKw || topic?.focus_keyword || "",
        secondary_keywords: topic?.secondary_keywords || [],
        angle: topic?.angle || "",
        audience: aiAudience,
      });
      await loadAll();
      setDraft(toDraft(res.post));
      setEditorTab("content");
      setView("list");
      toast(
        res.verify.length
          ? `Draft saved. Check the ${res.verify.length} [VERIFY] note${res.verify.length === 1 ? "" : "s"} before publishing.`
          : "Draft saved. Read it through before publishing.",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't write the draft", "error");
    } finally {
      setWritingDraft(null);
    }
  }

  function startDraftFromTopic(topic: BlogAiTopic | null) {
    setDraft(
      emptyDraft({
        title: topic?.title || customTopicTitle || "",
        slug: topic?.slug || "",
        post_type: topic?.post_type || aiPostType,
        category: topic?.category || (aiPostType === "news" ? "Hiring News" : "Career Guides"),
        focus_keyword: topic?.focus_keyword || customFocusKw || "",
        tags_text: (topic?.secondary_keywords || []).slice(0, 5).join(", "),
        schema_type: (topic?.post_type || aiPostType) === "news" ? "NewsArticle" : "BlogPosting",
        excerpt: topic?.angle || "",
      }),
    );
    setEditorTab("content");
    setView("list");
    toast("Draft initialized! Paste your AI-written article into the Tiptap editor.");
  }

  // ---------------------------------------------------------------- Editor View
  if (draft) {
    const normalizedSlug = sanitizeSlugChars(extractSlugFromUrlOrPath(draft.slug));
    const slugChangedWhilePublished =
      Boolean(draft.id) &&
      draft.original_status === "published" &&
      Boolean(normalizedSlug) &&
      normalizedSlug !== draft.original_slug;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Posts
            </Button>
            <div>
              <h2 className="text-lg font-semibold">{draft.id ? "Edit Post" : "Create Blog / News Post"}</h2>
              <p className="text-xs text-muted">/blog/{normalizedSlug || "your-slug"}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" loading={extractingSeo} onClick={handleAutoExtractSeo}>
              <Wand2 className="h-3.5 w-3.5" /> Auto-Fill SEO
            </Button>
            <Button
              size="sm"
              variant={editorTab === "preview" ? "primary" : "secondary"}
              onClick={() => setEditorTab(editorTab === "preview" ? "content" : "preview")}
            >
              <Eye className="h-3.5 w-3.5" /> {editorTab === "preview" ? "Back to Editor" : "Preview"}
            </Button>
            <Select
              aria-label="Post status"
              className="focus-ring h-9 rounded-xl border border-border bg-surface px-3 text-xs font-medium"
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value as "draft" | "published" })}
            >
              <option value="draft">Draft (hidden)</option>
              <option value="published">Published</option>
            </Select>
            <label className="flex items-center gap-2 text-xs text-muted">
              Publish on
              <input
                type="datetime-local"
                aria-label="Publish date and time"
                title="Leave empty to publish now. A future time schedules the post: it goes live by itself then."
                value={draft.publish_at}
                onChange={(e) => setDraft({ ...draft, publish_at: e.target.value })}
                className="focus-ring h-9 rounded-xl border border-border bg-surface px-2.5 text-xs text-foreground"
              />
            </label>
            {draft.status === "published" && draft.publish_at && new Date(draft.publish_at).getTime() > Date.now() && (
              <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium">Scheduled</span>
            )}
            {draft.id && draft.status === "published" && (
              <a
                href={`/blog/${normalizedSlug || draft.original_slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-medium hover:bg-surface-2"
              >
                <ExternalLink className="h-3.5 w-3.5" /> View Live
              </a>
            )}
            <Button size="sm" variant="primary" loading={saving} onClick={handleSavePost}>
              <Check className="h-3.5 w-3.5" /> Save Post
            </Button>
          </div>
        </div>

        <ErrorBox message={error} />

        {(draft.content_html + JSON.stringify(draft.faqs)).includes("[VERIFY") && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              This AI draft has <strong>[VERIFY: ...]</strong> notes: facts the AI couldn&apos;t back up. Check each one,
              replace it with the real fact (or cut the sentence), and remove the note. It can&apos;t be published until
              they&apos;re gone.
            </p>
          </div>
        )}

        {slugChangedWhilePublished && (
          <label className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.create_redirect_on_slug_change}
              onChange={(e) => setDraft({ ...draft, create_redirect_on_slug_change: e.target.checked })}
            />
            <span>
              <strong>Published post slug changed</strong> (from <code>/blog/{draft.original_slug}</code>). Automatically create a <strong>301 redirect</strong> to preserve rankings?
            </span>
          </label>
        )}

        {/* Editor sub-tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
          {(
            [
              ["content", "1. Article & Tiptap Editor"],
              ["seo", "2. SEO, Cover & SERP Preview"],
              ["faqs", `3. FAQ Schema (${draft.faqs.length})`],
              ["preview", "4. Live Preview"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setEditorTab(id)}
              className={`focus-ring rounded-xl px-3.5 py-2 text-xs font-medium transition sm:text-sm ${
                editorTab === id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {editorTab === "content" && (
          <div className="space-y-5">
            <Card>
              <div className="grid gap-4 sm:grid-cols-12">
                <label className="block space-y-1.5 sm:col-span-8">
                  <span className="block text-sm font-medium">Article Title (Rendered as Single H1)</span>
                  <input
                    className={INPUT}
                    value={draft.title}
                    placeholder="e.g. ATS Resume Format in India (2026): Complete Guide"
                    onChange={(e) => {
                      const title = e.target.value;
                      setDraft((d) => {
                        if (!d) return d;
                        const prevAuto = toBlogSlug(d.title);
                        const autoSlug = !d.id && (!d.slug || d.slug === prevAuto) ? toBlogSlug(title) : d.slug;
                        return { ...d, title, slug: autoSlug };
                      });
                    }}
                  />
                </label>
                <label className="block space-y-1.5 sm:col-span-4">
                  <span className="block text-sm font-medium">Type &amp; Schema</span>
                  <Select
                    className={INPUT}
                    value={draft.post_type}
                    onChange={(e) => {
                      const pt = e.target.value as "blog" | "news";
                      setDraft({
                        ...draft,
                        post_type: pt,
                        schema_type: pt === "news" ? "NewsArticle" : "BlogPosting",
                        category: pt === "news" && draft.category === "Career Guides" ? "Hiring News" : draft.category,
                      });
                    }}
                  >
                    <option value="blog">Blog Guide (BlogPosting)</option>
                    <option value="news">Latest News (NewsArticle)</option>
                  </Select>
                </label>

                <div className="block space-y-1.5 sm:col-span-5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="blog-url-slug" className="text-sm font-medium">
                      URL Slug (/blog/...)
                    </label>
                    {draft.title.trim() && draft.slug !== toBlogSlug(draft.title) && (
                      <button
                        type="button"
                        onClick={() => setDraft({ ...draft, slug: toBlogSlug(draft.title) })}
                        className="text-xs font-medium text-accent hover:underline"
                      >
                        From title
                      </button>
                    )}
                  </div>
                  <input
                    id="blog-url-slug"
                    className={INPUT}
                    value={draft.slug}
                    placeholder={toBlogSlug(draft.title) || "ats-resume-format-india-2026"}
                    onChange={(e) => setDraft({ ...draft, slug: extractSlugFromUrlOrPath(e.target.value) })}
                  />
                </div>
                <label className="block space-y-1.5 sm:col-span-4">
                  <span className="block text-sm font-medium">Category</span>
                  <Select className={INPUT} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block space-y-1.5 sm:col-span-3">
                  <span className="block text-sm font-medium">Author</span>
                  <input
                    className={INPUT}
                    list="blog-author-names"
                    value={draft.author_name}
                    onChange={(e) => setDraft({ ...draft, author_name: e.target.value })}
                  />
                  <datalist id="blog-author-names">
                    {(globalSeo?.authors || []).map((a) => (
                      <option key={a.slug} value={a.name} />
                    ))}
                  </datalist>
                  <span className="block text-xs text-muted">
                    {previewAuthor
                      ? `Links to /authors/${previewAuthor.slug}`
                      : globalSeo?.authors?.length
                        ? "Not a configured author: shown as plain text"
                        : "Add authors in SEO → Global to link bylines"}
                  </span>
                </label>

                <label className="block space-y-1.5 sm:col-span-8">
                  <span className="block text-sm font-medium">Short Excerpt (Shown on /blog cards)</span>
                  <input
                    className={INPUT}
                    value={draft.excerpt}
                    placeholder="1-2 clear sentences summarizing what the reader learns."
                    onChange={(e) => setDraft({ ...draft, excerpt: e.target.value })}
                  />
                </label>
                <label className="block space-y-1.5 sm:col-span-4">
                  <span className="block text-sm font-medium">Tags (comma separated)</span>
                  <input
                    className={INPUT}
                    value={draft.tags_text}
                    placeholder="ATS, Freshers, Resume"
                    onChange={(e) => setDraft({ ...draft, tags_text: e.target.value })}
                  />
                </label>
              </div>
              <label className="mt-4 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.featured}
                  onChange={(e) => setDraft({ ...draft, featured: e.target.checked })}
                />
                <span>Pin as Featured Post at top of /blog</span>
              </label>
            </Card>

            {/* Tiptap Rich Editor */}
            <TiptapBlogEditor
              value={draft.content_html}
              onChange={(html) => setDraft((d) => (d ? { ...d, content_html: html } : d))}
            />
          </div>
        )}

        {editorTab === "seo" && liveSeo && (
          <div className="grid gap-6 xl:grid-cols-[1.2fr_0.9fr]">
            <div className="space-y-6">
              <Card>
                <SectionTitle icon={<ImageIcon className="h-4 w-4" />}>Cover Image (Recommended 1200×630)</SectionTitle>
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">Cover Image URL</span>
                      <input
                        className={INPUT}
                        value={draft.cover_image}
                        placeholder="/api/public/media/... or https://..."
                        onChange={(e) => setDraft({ ...draft, cover_image: e.target.value })}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">Cover Image Alt Text</span>
                      <input
                        className={INPUT}
                        value={draft.cover_image_alt}
                        placeholder="Descriptive alt text for Google Images"
                        onChange={(e) => setDraft({ ...draft, cover_image_alt: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={coverFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadCover(f);
                        e.target.value = "";
                      }}
                    />
                    <Button size="sm" variant="secondary" loading={uploadingCover} onClick={() => coverFileRef.current?.click()}>
                      <Upload className="h-3.5 w-3.5" /> Upload Cover Image
                    </Button>
                    {media.length > 0 && (
                      <Select
                        aria-label="Pick from media library"
                        className="focus-ring h-9 rounded-xl border border-border bg-surface px-3 text-xs"
                        value=""
                        onChange={(e) => {
                          const item = media.find((m) => m.url === e.target.value);
                          if (item) {
                            setDraft({
                              ...draft,
                              cover_image: item.url,
                              cover_image_alt: draft.cover_image_alt || item.alt_text || draft.title,
                            });
                          }
                        }}
                      >
                        <option value="" disabled>
                          Choose from uploaded library…
                        </option>
                        {media.map((m) => (
                          <option key={m.id} value={m.url}>
                            {m.filename}
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>
                  {draft.cover_image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={draft.cover_image}
                      alt={draft.cover_image_alt || draft.title}
                      className="max-h-48 w-full rounded-xl border border-border object-cover"
                    />
                  )}
                </div>
              </Card>

              <Card>
                <SectionTitle icon={<Search className="h-4 w-4" />}>Search &amp; Social SEO</SectionTitle>
                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="flex items-center justify-between text-sm font-medium">
                      <span>SEO Title</span>
                      <span className={`text-xs tabular-nums ${draft.seo_title.length > 60 ? "text-warning" : "text-muted"}`}>
                        {draft.seo_title.length} / 60 chars
                      </span>
                    </span>
                    <input
                      className={INPUT}
                      value={draft.seo_title}
                      placeholder={liveSeo.title}
                      onChange={(e) => setDraft({ ...draft, seo_title: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="flex items-center justify-between text-sm font-medium">
                      <span>Meta Description</span>
                      <span className={`text-xs tabular-nums ${draft.meta_description.length > 160 ? "text-warning" : "text-muted"}`}>
                        {draft.meta_description.length} / 160 chars
                      </span>
                    </span>
                    <textarea
                      className={`${INPUT} h-auto min-h-20 py-2`}
                      value={draft.meta_description}
                      placeholder={liveSeo.desc}
                      onChange={(e) => setDraft({ ...draft, meta_description: e.target.value })}
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">Focus Keyword</span>
                      <input
                        className={INPUT}
                        value={draft.focus_keyword}
                        placeholder="e.g. ATS resume format India"
                        onChange={(e) => setDraft({ ...draft, focus_keyword: e.target.value })}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm font-medium">Canonical URL (optional override)</span>
                      <input
                        className={INPUT}
                        value={draft.canonical_url}
                        placeholder={liveSeo.canonical}
                        onChange={(e) => setDraft({ ...draft, canonical_url: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-6 pt-1">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.robots_index}
                        onChange={(e) => setDraft({ ...draft, robots_index: e.target.checked })}
                      />
                      Allow search engines to index (`index`)
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.robots_follow}
                        onChange={(e) => setDraft({ ...draft, robots_follow: e.target.checked })}
                      />
                      Allow link following (`follow`)
                    </label>
                  </div>
                </div>
              </Card>
            </div>

            {/* Right: Live SERP Preview + SEO Checklist */}
            <div className="space-y-6">
              <Card>
                <SectionTitle icon={<Search className="h-4 w-4" />}>Google Search Preview</SectionTitle>
                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="truncate text-xs text-muted">
                    {globalSeo?.brand_name || "ApplyAlter"} › blog › {liveSeo.slugClean}
                  </p>
                  <p className="mt-1 truncate text-base font-medium text-[#1a0dab] dark:text-[#8ab4f8]">
                    {liveSeo.title}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{liveSeo.desc}</p>
                </div>
              </Card>

              <Card>
                <SectionTitle icon={<Sparkles className="h-4 w-4" />}>Live Content SEO Checks</SectionTitle>
                <ul className="space-y-2.5 text-xs">
                  {liveSeo.checks.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      {c.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      )}
                      <span className={c.ok ? "text-foreground" : "text-muted"}>{c.label}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        )}

        {editorTab === "faqs" && (
          <Card>
            <SectionTitle
              icon={<Info className="h-4 w-4" />}
              aside={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDraft({ ...draft, faqs: [...draft.faqs, { question: "", answer: "" }] })}
                >
                  <Plus className="h-3.5 w-3.5" /> Add FAQ
                </Button>
              }
            >
              FAQ Schema (Google Rich Results)
            </SectionTitle>
            <p className="-mt-2 mb-4 text-xs text-muted">
              FAQs added here automatically render cleanly at the bottom of the article AND emit valid{" "}
              <code>FAQPage</code> JSON-LD structured data. Tip: Click &ldquo;Auto-Fill SEO&rdquo; above if your pasted
              article already has <code>H3</code> question headings!
            </p>
            {draft.faqs.length === 0 ? (
              <EmptyState title="No FAQs added yet">Add Q&amp;As or click &ldquo;Auto-Fill SEO&rdquo; after pasting your article.</EmptyState>
            ) : (
              <div className="space-y-4">
                {draft.faqs.map((faq, idx) => (
                  <div key={idx} className="rounded-xl border border-border bg-surface-2/25 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted">FAQ #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, faqs: draft.faqs.filter((_, i) => i !== idx) })
                        }
                        className="text-xs text-danger hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      className={INPUT}
                      placeholder="Question..."
                      value={faq.question}
                      onChange={(e) => {
                        const next = [...draft.faqs];
                        next[idx] = { ...faq, question: e.target.value };
                        setDraft({ ...draft, faqs: next });
                      }}
                    />
                    <textarea
                      className={`${INPUT} h-auto min-h-20 py-2`}
                      placeholder="Clear concise answer..."
                      value={faq.answer}
                      onChange={(e) => {
                        const next = [...draft.faqs];
                        next[idx] = { ...faq, answer: e.target.value };
                        setDraft({ ...draft, faqs: next });
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {editorTab === "preview" && liveSeo && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-border bg-surface-2/40 px-4 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-xs">
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent">
                  {draft.status === "published"
                    ? draft.publish_at && new Date(draft.publish_at).getTime() > Date.now()
                      ? "Scheduled Preview"
                      : "Published Preview"
                    : "Draft Preview"}
                </span>
                <span className="truncate font-mono text-muted">{liveSeo.canonical}</span>
              </div>
              <div className="flex items-center gap-1 rounded-[12px] border border-border bg-surface p-1">
                <button
                  type="button"
                  onClick={() => setPreviewViewport("desktop")}
                  className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-xs font-medium transition ${
                    previewViewport === "desktop" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport("mobile")}
                  className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-xs font-medium transition ${
                    previewViewport === "mobile" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" /> Mobile
                </button>
              </div>
            </div>

            <div
              className={`mx-auto rounded-[22px] border border-border bg-background transition-all ${
                previewViewport === "mobile" ? "max-w-[400px] p-4 shadow-sm" : "w-full p-5 sm:p-8"
              }`}
            >
              <BlogArticleView
                article={{
                  title: draft.title.trim() || "Untitled Article",
                  excerpt: draft.excerpt.trim(),
                  post_type: draft.post_type,
                  category: draft.category,
                  author_name: draft.author_name.trim() || "ApplyAlter Editorial",
                  author: previewAuthor,
                  date_iso: draft.publish_at ? new Date(draft.publish_at).toISOString() : new Date().toISOString(),
                  reading_time_min: Math.max(1, Math.ceil(liveSeo.words / 200)),
                  cover_image: draft.cover_image.trim(),
                  cover_image_alt: draft.cover_image_alt.trim(),
                  content_html:
                    draft.content_html.trim() && stripTags(draft.content_html)
                      ? draft.content_html
                      : "<p><em>No article content yet. Switch to the Editor tab to write or paste your article.</em></p>",
                  tags: draft.tags_text
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean),
                  faqs: draft.faqs.filter((f) => f.question.trim() || f.answer.trim()),
                  canonical_url: liveSeo.canonical,
                }}
                previewMode
                compactSidebar={previewViewport === "mobile"}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- Top Hub View
  return (
    <div className="space-y-[14px]">
      {/* Sub-navigation: segmented pills like the rest of the app */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-3 gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px] lg:inline-flex dark:bg-[var(--surface-2)]">
          {(
            [
              ["list", "All Blog & News Posts", Newspaper],
              ["ai-studio", "AI Topic & Prompt Studio", Sparkles],
              ["media", `Media Library (${media.length})`, ImageIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`focus-ring inline-flex min-h-11 flex-col items-center justify-center gap-1 rounded-[10px] px-2 py-1.5 text-center text-[13px] transition lg:min-h-0 lg:flex-row lg:gap-1.5 lg:px-3 ${
                view === id
                  ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                  : "text-[var(--grey)] hover:text-[var(--ink)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            size="sm"
            variant="secondary"
            loading={seedingGuides}
            className="w-full sm:w-auto"
            onClick={handleSeedGuides}
          >
            <Sparkles className="h-3.5 w-3.5" /> Publish 7 Starter Guides
          </Button>
          <Button
            size="sm"
            variant="primary"
            className="w-full lg:w-auto"
            onClick={() => {
            setDraft(emptyDraft());
            setEditorTab("content");
          }}
        >
          <Plus className="h-3.5 w-3.5" /> New Article / News
        </Button>
        </div>
      </div>

      <ErrorBox message={error} />

      {/* Blog KPI row like the design */}
      {view === "list" && posts && (() => {
        const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
        const published = posts.filter((p) => postState(p) === "Published");
        const newThisMonth = published.filter((p) => p.published_at && Date.parse(p.published_at) >= monthStart).length;
        const drafts = posts.filter((p) => postState(p) === "Draft").length;
        const scheduled = posts
          .filter((p) => postState(p) === "Scheduled" && p.published_at)
          .sort((a, b) => Date.parse(a.published_at!) - Date.parse(b.published_at!));
        const last = [...posts].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
        const tile = "rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]";
        const big = "mt-2.5 text-[34px] font-light leading-none tracking-[-0.035em] tabular-nums min-[1440px]:text-[40px]";
        const pill = "mt-2.5 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold";
        const grey = `${pill} bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]`;
        const fmt = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
        return (
          <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-4">
            <div className={tile}>
              <span className="text-[13px] text-[var(--grey)]">Published posts</span>
              <p className={big}>{published.length}</p>
              <span className={`${pill} bg-[var(--mint)] text-[var(--gdark)]`}>+{newThisMonth} this month</span>
            </div>
            <div className={tile}>
              <span className="text-[13px] text-[var(--grey)]">Drafts</span>
              <p className={big}>{drafts}</p>
              <span className={grey}>In progress</span>
            </div>
            <div className={tile}>
              <span className="text-[13px] text-[var(--grey)]">Last updated</span>
              <p className="mt-2.5 truncate font-semibold">{last ? fmt(last.updated_at) : "—"}</p>
              <span className={`${grey} max-w-full truncate`}>{last ? last.title : "No posts yet"}</span>
            </div>
            <div className={tile}>
              <span className="text-[13px] text-[var(--grey)]">Next scheduled</span>
              <p className="mt-2.5 truncate font-semibold">{scheduled[0] ? fmt(scheduled[0].published_at!) : "Nothing scheduled"}</p>
              <span className={`${grey} max-w-full truncate`}>{scheduled[0] ? scheduled[0].title : "Set a publish date in a post"}</span>
            </div>
          </div>
        );
      })()}

      {/* 1. Posts List */}
      {view === "list" && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <input
              className={`${INPUT} max-w-xs`}
              placeholder="Search title, topic or slug"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              aria-label="Status"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as "all" | PostState)}
              className="focus-ring h-10 rounded-xl border border-border bg-surface px-3 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="Published">Published</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Draft">Draft</option>
            </Select>
            {posts && (
              <span className="ml-auto text-xs text-muted tabular-nums">
                {sortedPosts.length} of {posts.length}
              </span>
            )}
          </div>

          {!posts ? (
            <Skeleton className="h-48 !rounded-xl" />
          ) : sortedPosts.length === 0 ? (
            <EmptyState title={posts.length ? "No posts match" : "No posts yet"}>
              {posts.length ? "Try another search or status." : <>Press <strong>New Article / News</strong> to write the first one.</>}
            </EmptyState>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-surface-2/60 text-left text-xs text-muted">
                  <tr>
                    <th className="w-8 py-2.5 pr-0 pl-4">
                      <SelectAllBox sel={postSel} label="Select all posts" />
                    </th>
                    {(
                      [
                        ["title", "Title"],
                        ["category", "Topic"],
                        ["state", "Status"],
                        ["published_at", "Publish date"],
                        ["updated_at", "Updated"],
                      ] as [SortKey, string][]
                    ).map(([key, label]) => (
                      <th
                        key={key}
                        className="px-4 py-2.5 font-medium"
                        aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                            else {
                              setSortKey(key);
                              setSortDir(key === "title" || key === "category" ? "asc" : "desc");
                            }
                          }}
                          className="inline-flex items-center gap-1 hover:text-foreground"
                        >
                          {label}
                          <span aria-hidden className={sortKey === key ? "text-foreground" : "opacity-30"}>
                            {sortKey === key && sortDir === "asc" ? "↑" : "↓"}
                          </span>
                        </button>
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedPosts.map((p) => {
                    const st = postState(p);
                    const edit = () => {
                      setDraft(toDraft(p));
                      setEditorTab("content");
                    };
                    return (
                      <tr key={p.id} className="hover:bg-surface-2/40">
                        <td className="w-8 py-3 pr-0 pl-4">
                          <RowBox checked={postSel.has(p)} onChange={() => postSel.toggle(p)} label={`Select ${p.title}`} />
                        </td>
                        <td className="max-w-[320px] px-4 py-3">
                          <button type="button" onClick={edit} className="block max-w-full truncate text-left font-medium hover:underline" title={p.title}>
                            {p.title}
                          </button>
                          <span className="block truncate text-xs text-muted">/blog/{p.slug}</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted">{p.category}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                              st === "Published" ? "bg-foreground text-background" : st === "Scheduled" ? "border border-foreground" : "bg-surface-2 text-muted"
                            }`}
                          >
                            {st}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted tabular-nums">{fmtDate(p.published_at)}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted tabular-nums">{fmtDate(p.updated_at)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {st === "Published" && (
                              <a
                                href={`/blog/${p.slug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`View ${p.title}`}
                                title="View"
                                className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-foreground"
                              >
                                <ExternalLink className="h-4 w-4" />
                              </a>
                            )}
                            <Button size="sm" variant="secondary" onClick={edit}>
                              Edit
                            </Button>
                            <AsyncButton swap
                              type="button"
                              aria-label={`Delete ${p.title}`}
                              title="Delete"
                              onClick={() => handleDeletePost(p)}
                              className="rounded-lg p-2 text-muted transition hover:bg-surface-2 hover:text-danger"
                            >
                              <Trash2 className="h-4 w-4" />
                            </AsyncButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <BulkPill
            count={postSel.picked.length}
            busy={bulkBusy}
            onClear={postSel.clear}
            actions={[
              { key: "publish", label: "Publish", busyLabel: "Publishing...", icon: Send, hidden: !toPublish.length,
                onClick: () => bulkStatus("publish", "Published", toPublish, "published") },
              { key: "unpublish", label: "Move to draft", busyLabel: "Moving...", icon: EyeOff, hidden: !toUnpublish.length,
                onClick: () => bulkStatus("unpublish", "Moved to draft", toUnpublish, "draft") },
              { key: "delete", label: "Delete", busyLabel: "Deleting...", icon: Trash2, danger: true, onClick: bulkDeletePosts },
            ]}
          />
        </Card>
      )}

      {/* 2. AI Topic & Prompt Studio */}
      {view === "ai-studio" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <SectionTitle icon={<Sparkles className="h-4 w-4" />}>
              1. Generate SEO Topics &amp; News Angles
            </SectionTitle>
            <p className="-mt-2 mb-4 text-xs text-muted">
              Uses Gemini (the blog&apos;s AI, set under AI &amp; Job sources) to suggest topics, then write a full draft
              with links to our free tools and our own job data. Drafts are never published by themselves: read and
              check every one first.
            </p>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted">Content Type</span>
                  <Select
                    className={INPUT}
                    value={aiPostType}
                    onChange={(e) => setAiPostType(e.target.value as "blog" | "news")}
                  >
                    <option value="blog">Evergreen Blog Guide</option>
                    <option value="news">Latest Hiring News / Update</option>
                  </Select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted">Target Audience</span>
                  <input
                    className={INPUT}
                    value={aiAudience}
                    onChange={(e) => setAiAudience(e.target.value)}
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted">Seed Keyword / Idea (optional)</span>
                <div className="flex gap-2">
                  <input
                    className={INPUT}
                    placeholder="e.g. ATS resume India, fresher layoffs 2026, cold email HR"
                    value={aiSeed}
                    onChange={(e) => setAiSeed(e.target.value)}
                  />
                  <Button variant="primary" loading={aiLoadingTopics} onClick={handleGenerateTopics}>
                    Generate Topics
                  </Button>
                </div>
              </label>
              {aiSourceNote && <p className="text-xs text-muted">{aiSourceNote}</p>}
            </div>

            {aiTopics.length > 0 && (
              <div className="mt-5 space-y-3">
                {aiTopics.map((t, i) => (
                  <div
                    key={i}
                    className={`rounded-xl border p-3.5 text-sm transition ${
                      selectedTopic?.title === t.title ? "border-accent bg-accent-soft/20" : "border-border bg-surface-2/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-foreground">{t.title}</p>
                      <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
                        {t.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{t.angle}</p>
                    <p className="mt-1.5 text-[11px] text-muted">
                      Focus KW: <code className="text-foreground">{t.focus_keyword}</code> · Intent: {t.search_intent}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={writingDraft === t.title}
                        disabled={writingDraft !== null}
                        onClick={() => handleWriteDraft(t)}
                      >
                        <Wand2 className="h-3.5 w-3.5" /> Write Draft with Gemini
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={generatingPrompt && selectedTopic?.title === t.title}
                        onClick={() => handleBuildPrompt(t)}
                      >
                        Build Prompt →
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => startDraftFromTopic(t)}>
                        Open Draft in Editor
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <SectionTitle
              icon={<Copy className="h-4 w-4" />}
              aside={
                generatedPrompt && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      await navigator.clipboard.writeText(generatedPrompt);
                      toast("Master prompt copied! Paste it into your AI writer.");
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Prompt
                  </Button>
                )
              }
            >
              2. Master Writing Prompt (Copy &amp; Paste Anywhere)
            </SectionTitle>

            <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
              <input
                className={INPUT}
                placeholder="Or type custom topic title..."
                value={customTopicTitle}
                onChange={(e) => setCustomTopicTitle(e.target.value)}
              />
              <input
                className={INPUT}
                placeholder="Focus keyword..."
                value={customFocusKw}
                onChange={(e) => setCustomFocusKw(e.target.value)}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!customTopicTitle.trim()}
                onClick={() => handleBuildPrompt(null, customTopicTitle, customFocusKw)}
              >
                Build
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!customTopicTitle.trim() || writingDraft !== null}
                loading={writingDraft !== null && writingDraft === customTopicTitle.trim()}
                onClick={() => handleWriteDraft(null, customTopicTitle, customFocusKw)}
              >
                <Wand2 className="h-3.5 w-3.5" /> Write Draft
              </Button>
            </div>

            {generatedPrompt ? (
              <div className="space-y-3">
                <textarea
                  readOnly
                  className="focus-ring w-full rounded-xl border border-border bg-surface-2/30 p-3 font-mono text-xs min-h-80"
                  value={generatedPrompt}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    Includes SEO structure, tables, India context, internal links &amp; FAQs.
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => startDraftFromTopic(selectedTopic)}
                  >
                    Step 3: Paste Result into Editor →
                  </Button>
                </div>
              </div>
            ) : (
              <EmptyState title="Select a topic or enter one above">
                Click <strong>Build Prompt</strong> on any topic card to generate a structured SEO writing prompt you can
                copy into ChatGPT, Claude, or Gemini.
              </EmptyState>
            )}
          </Card>
        </div>
      )}

      {/* 3. Media Library */}
      {view === "media" && (
        <Card>
          <SectionTitle
            icon={<ImageIcon className="h-4 w-4" />}
            aside={
              <div>
                <input
                  ref={mediaUploadRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setMediaUploading(true);
                      try {
                        await api.admin.uploadMedia(f, f.name.replace(/\.[^.]+$/, ""));
                        toast("Image uploaded to media library");
                        await loadAll();
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Upload failed", "error");
                      } finally {
                        setMediaUploading(false);
                      }
                    }
                    e.target.value = "";
                  }}
                />
                <Button size="sm" variant="primary" loading={mediaUploading} onClick={() => mediaUploadRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" /> Upload Image (Max 3MB)
                </Button>
              </div>
            }
          >
            Uploaded Media Library
          </SectionTitle>
          {media.length === 0 ? (
            <EmptyState title="No images uploaded yet">
              Upload images here or directly inside the Tiptap editor (supports drag-drop and Ctrl+V clipboard screenshots).
            </EmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {media.map((m) => (
                <div key={m.id} className="overflow-hidden rounded-xl border border-border bg-surface">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt={m.alt_text || m.filename} className="h-36 w-full object-cover" />
                  <div className="space-y-2 p-3 text-xs">
                    <p className="truncate font-medium" title={m.filename}>
                      {m.filename}
                    </p>
                    <p className="text-muted">{(m.size_bytes / 1024).toFixed(1)} KB</p>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(m.url);
                          toast("Image URL copied");
                        }}
                        className="rounded-lg border border-border px-2 py-1 hover:bg-surface-2"
                      >
                        Copy URL
                      </button>
                      <AsyncButton
                        type="button"
                        onClick={async () => {
                          try {
                            await api.admin.deleteMedia(m.id);
                            toast("Image deleted");
                            await loadAll();
                          } catch (e) {
                            toast(e instanceof Error ? e.message : "Couldn't delete it", "error");
                          }
                        }}
                        className="text-danger hover:underline"
                      >
                        Delete
                      </AsyncButton>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
