"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { Url } from "@/components/Url";
import { useUrlParam, useUrlText } from "@/lib/useUrlParam";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode2,
  Gauge,
  Globe,
  Info,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  SearchCheck,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminAnalyticsIntegrations } from "@/components/admin/AdminAnalyticsIntegrations";
import { AdminPageSpeedManager } from "@/components/admin/AdminPageSpeedManager";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, EmptyState, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { openCmsPageEditor } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type {
  CmsAuthor,
  CmsPage,
  SeoAuditRunResult,
  SeoDashboardData,
  SeoGlobalConfig,
  SeoIssue,
  SeoRedirect,
  SitemapPreviewData,
} from "@/lib/types";
import { Select } from "@/components/Select";

const INPUT =
  "focus-ring h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm transition placeholder:text-muted focus:border-accent";

type SeoSubTab =
  | "dashboard"
  | "global"
  | "redirects"
  | "sitemap"
  | "indexing"
  | "schema"
  | "audit"
  | "analytics"
  | "pagespeed";

type SeoCluster = "health" | "setup" | "analytics";

const SEO_PILLS: { id: SeoCluster; label: string; tabs: SeoSubTab[] }[] = [
  { id: "health", label: "Health", tabs: ["dashboard", "audit", "redirects"] },
  { id: "setup", label: "Setup", tabs: ["global", "sitemap", "indexing", "schema"] },
  { id: "analytics", label: "Analytics", tabs: ["analytics", "pagespeed"] },
];

const SUB_TABS: { id: SeoSubTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "SEO Dashboard", icon: LayoutDashboard },
  { id: "global", label: "Global SEO Settings", icon: Globe },
  { id: "redirects", label: "Redirect Manager", icon: ArrowRightLeft },
  { id: "sitemap", label: "Sitemap Management", icon: FileCode2 },
  { id: "indexing", label: "Indexing Settings", icon: ShieldCheck },
  { id: "schema", label: "Structured Data", icon: Code2 },
  { id: "audit", label: "SEO Audit / Issues", icon: SearchCheck },
  { id: "analytics", label: "Analytics & Integrations", icon: BarChart3 },
  { id: "pagespeed", label: "PageSpeed Insights", icon: Gauge },
];

type RedirectDraft = {
  id?: number;
  source_path: string;
  destination_url: string;
  status_code: 301 | 302;
  enabled: boolean;
  note: string;
};

export function AdminSeoManager() {
  const [sub, setSub] = useUrlParam<SeoSubTab>("view", "dashboard", SUB_TABS.map((t) => t.id));
  const [dashboard, setDashboard] = useState<SeoDashboardData | null>(null);
  const [globalCfg, setGlobalCfg] = useState<SeoGlobalConfig | null>(null);
  const [redirects, setRedirects] = useState<SeoRedirect[] | null>(null);
  const [sitemap, setSitemap] = useState<SitemapPreviewData | null>(null);
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [auditRun, setAuditRun] = useState<SeoAuditRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [runningAudit, setRunningAudit] = useState(false);

  // Redirect manager filters & editor
  const [redirSearch, setRedirSearch] = useUrlText("q");
  const [redirStatusFilter, setRedirStatusFilter] = useUrlParam<"all" | "301" | "302" | "disabled">("redirects", "all", ["all", "301", "302", "disabled"]);
  const [redirDraft, setRedirDraft] = useState<RedirectDraft | null>(null);
  const [savingRedir, setSavingRedir] = useState(false);

  // Audit filter
  const [auditFilter, setAuditFilter] = useUrlParam<"all" | "critical" | "warning" | "recommendation">("issues", "all", ["all", "critical", "warning", "recommendation"]);
  const [socialUrlsText, setSocialUrlsText] = useState("");

  const toast = useToast();

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [d, g, r, s, p] = await Promise.all([
        api.admin.seoDashboard(),
        api.admin.seoGlobal(),
        api.admin.seoRedirects(),
        api.admin.seoSitemapPreview(),
        api.admin.cmsPages(),
      ]);
      setDashboard(d);
      setGlobalCfg(g);
      setSocialUrlsText((g.org_social_urls || []).join("\n"));
      setRedirects(r.redirects);
      setSitemap(s);
      setPages(p.pages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load SEO data");
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);
  useAdminRefresh(loadAll);

  async function saveGlobal(patch?: Partial<SeoGlobalConfig>) {
    if (!globalCfg) return;
    setSavingGlobal(true);
    setError(null);
    try {
      const socialUrls = socialUrlsText
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const updated = await api.admin.saveSeoGlobal({
        ...globalCfg,
        org_social_urls: socialUrls,
        ...patch,
      });
      setGlobalCfg(updated);
      setSocialUrlsText((updated.org_social_urls || []).join("\n"));
      toast("SEO settings saved");
      await loadAll();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Save failed";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSavingGlobal(false);
    }
  }

  async function runAudit() {
    setRunningAudit(true);
    setError(null);
    try {
      const res = await api.admin.seoAudit();
      setAuditRun(res);
      toast("Full site SEO audit completed");
      await loadAll();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Audit failed", "error");
    } finally {
      setRunningAudit(false);
    }
  }

  async function saveRedirect() {
    if (!redirDraft) return;
    setSavingRedir(true);
    try {
      if (redirDraft.id) {
        await api.admin.updateSeoRedirect(redirDraft.id, redirDraft);
        toast("Redirect updated");
      } else {
        await api.admin.createSeoRedirect(redirDraft);
        toast("Redirect created");
      }
      setRedirDraft(null);
      await loadAll();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Redirect validation failed", "error");
    } finally {
      setSavingRedir(false);
    }
  }

  async function toggleRedirect(r: SeoRedirect) {
    try {
      await api.admin.updateSeoRedirect(r.id, { ...r, enabled: !r.enabled });
      await loadAll();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to toggle redirect", "error");
    }
  }

  async function removeRedirect(r: SeoRedirect) {
    const ok = await swalConfirm({
      title: `Delete redirect ${r.source_path}?`,
      text: `Visitors requesting ${r.source_path} will no longer redirect to ${r.destination_url}.`,
      confirmText: "Delete redirect",
      icon: "warning",
    });
    if (!ok) return;
    try {
      await api.admin.deleteSeoRedirect(r.id);
      toast("Redirect deleted");
      await loadAll();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Delete failed", "error");
    }
  }

  const filteredRedirects = useMemo(() => {
    if (!redirects) return [];
    const q = redirSearch.trim().toLowerCase();
    return redirects.filter((r) => {
      if (q && !r.source_path.toLowerCase().includes(q) && !r.destination_url.toLowerCase().includes(q)) return false;
      if (redirStatusFilter === "301" && r.status_code !== 301) return false;
      if (redirStatusFilter === "302" && r.status_code !== 302) return false;
      if (redirStatusFilter === "disabled" && r.enabled) return false;
      return true;
    });
  }, [redirects, redirSearch, redirStatusFilter]);

  // Combine stored page audits if no fresh manual run in current state yet
  const activeIssues: SeoIssue[] = useMemo(() => {
    if (auditRun) return auditRun.issues;
    const out: SeoIssue[] = [];
    for (const p of pages) {
      for (const iss of p.audit?.issues ?? []) {
        out.push({ ...iss, page_id: p.id, slug: p.slug, page_title: p.title });
      }
    }
    return out;
  }, [auditRun, pages]);

  const filteredIssues = useMemo(() => {
    if (auditFilter === "all") return activeIssues;
    return activeIssues.filter((i) => i.severity === auditFilter);
  }, [activeIssues, auditFilter]);

  // Exactly what the site serves (built by the backend), as of the last save.
  const orgJsonLdPreview = useMemo(
    () =>
      globalCfg?.organization_graph
        ? { "@context": "https://schema.org", "@graph": globalCfg.organization_graph }
        : null,
    [globalCfg],
  );

  const activeCluster = SEO_PILLS.find((c) => c.tabs.includes(sub)) ?? SEO_PILLS[0];
  const show = (id: SeoSubTab) => activeCluster.tabs.includes(id);

  return (
    <div className="space-y-[14px]">
      {/* Flattened: 3 clean pills only (zero nested sub-tabs) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px]"
          role="tablist"
          aria-label="SEO sections"
        >
          {SEO_PILLS.map((c) => {
            const on = c.id === activeCluster.id;
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setSub(c.tabs[0])}
                className={`focus-ring rounded-[9px] px-4 py-1.5 text-[13px] font-semibold transition ${
                  on
                    ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <span className="text-[12.5px] text-[var(--grey)]">
          {activeCluster.id === "health" && "Score, audit issues & redirect rules"}
          {activeCluster.id === "setup" && "Global SEO, sitemap, indexing & schema"}
          {activeCluster.id === "analytics" && "GA4, Search Console, IndexNow & PageSpeed"}
        </span>
      </div>

      <ErrorBox message={error} />

      {show("dashboard") && (
        <div className="space-y-[14px]">
          {!dashboard ? (
            <Skeleton className="h-64 !rounded-2xl" />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-4 [&>*]:min-w-0">
                <Metric label="Total public pages" value={dashboard.stats.total_public_pages} sub={`${dashboard.stats.published_pages} published · ${dashboard.stats.draft_pages} drafts`} />
                <Metric label="Indexable / Sitemap URLs" value={dashboard.stats.sitemap_urls} sub={`${dashboard.stats.indexable_pages} indexable · ${dashboard.stats.noindex_pages} noindex`} />
                <Metric label="Metadata issues" value={dashboard.stats.missing_seo_titles + dashboard.stats.missing_meta_descriptions + dashboard.stats.duplicate_seo_titles + dashboard.stats.duplicate_descriptions} sub={`${dashboard.stats.duplicate_seo_titles} duplicate titles · ${dashboard.stats.duplicate_descriptions} dup desc`} />
                <Metric label="Active redirects" value={dashboard.stats.redirects_enabled} sub={`${dashboard.stats.redirects_total} total · ${dashboard.stats.redirects_hits} recorded hits`} />
              </div>

              {/* min-w-0: a long URL in a list must wrap, not push the card past the screen */}
              <div className="grid gap-[14px] lg:grid-cols-2 lg:items-start [&>*]:min-w-0 [&_a]:[overflow-wrap:anywhere]">
                <Card>
                  <SectionTitle
                    icon={<AlertTriangle className="h-4 w-4" />}
                    aside={
                      <Button size="sm" variant="secondary" onClick={() => setSub("audit")}>
                        Full Audit
                      </Button>
                    }
                  >
                    Pages Needing Attention
                  </SectionTitle>
                  <div className="space-y-4 text-sm">
                    <IssueList title="Missing SEO title" items={dashboard.lists.missing_title} />
                    <IssueList title="Missing meta description" items={dashboard.lists.missing_description} />
                    <IssueList title="Missing canonical URL" items={dashboard.lists.missing_canonical} />
                    <IssueList title="Missing H1 heading (custom CMS pages)" items={dashboard.lists.missing_h1} />
                    <IssueList title="Broken internal links" items={dashboard.lists.broken_links} />
                    {dashboard.lists.duplicate_titles.length > 0 && (
                      <div>
                        <p className="font-medium text-danger">
                          Duplicate SEO titles ({dashboard.lists.duplicate_titles.length} group(s))
                        </p>
                        {dashboard.lists.duplicate_titles.map((grp, i) => (
                          <div key={i} className="mt-1 flex flex-wrap gap-2">
                            {grp.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => openCmsPageEditor(p.id, "seo")}
                                className="rounded-lg bg-surface-2 px-2 py-1 text-xs underline-offset-2 hover:underline"
                              >
                                {p.slug}
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                    {dashboard.lists.duplicate_descriptions.length > 0 && (
                      <div>
                        <p className="font-medium text-warning">
                          Duplicate meta descriptions ({dashboard.lists.duplicate_descriptions.length} group(s))
                        </p>
                        {dashboard.lists.duplicate_descriptions.map((grp, i) => (
                          <div key={i} className="mt-1 flex flex-wrap gap-2">
                            {grp.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => openCmsPageEditor(p.id, "seo")}
                                className="rounded-lg bg-surface-2 px-2 py-1 text-xs underline-offset-2 hover:underline"
                              >
                                {p.slug}
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                    {dashboard.stats.missing_seo_titles === 0 &&
                      dashboard.stats.missing_meta_descriptions === 0 &&
                      dashboard.stats.duplicate_seo_titles === 0 &&
                      dashboard.stats.duplicate_descriptions === 0 &&
                      dashboard.stats.broken_internal_link_pages === 0 && (
                        <p className="flex items-center gap-2 text-success">
                          <CheckCircle2 className="h-4 w-4" /> All configured pages have unique titles, descriptions, and clean links.
                        </p>
                      )}
                  </div>
                </Card>

                <Card>
                  <SectionTitle
                    icon={<Activity className="h-4 w-4" />}
                    aside={
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setSub("analytics")}>
                          Analytics →
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setSub("pagespeed")}>
                          PageSpeed →
                        </Button>
                      </div>
                    }
                  >
                    External Search &amp; Analytics Tools
                  </SectionTitle>
                  <div className="space-y-3 text-sm">
                    <StatusRow
                      label="Google Search Console / Bing Verification"
                      connected={dashboard.integrations.search_console_connected}
                      detail={dashboard.integrations.search_console_connected ? "Verification meta tag active in <head>" : "Not configured yet"}
                    />
                    <StatusRow
                      label="Google Analytics 4 (GA4)"
                      connected={dashboard.integrations.ga4_connected}
                      detail={dashboard.integrations.ga4_connected ? `Measurement ID: ${globalCfg?.ga4_measurement_id}` : "Not connected — configure in Analytics & Integrations"}
                    />
                    <StatusRow
                      label="Google Tag Manager (GTM)"
                      connected={dashboard.integrations.gtm_connected}
                      detail={dashboard.integrations.gtm_connected ? `Container: ${globalCfg?.gtm_container_id}` : "Optional container unconfigured"}
                    />
                    <StatusRow
                      label="Microsoft Clarity"
                      connected={dashboard.integrations.clarity_connected}
                      detail={dashboard.integrations.clarity_connected ? `Project ID: ${globalCfg?.clarity_project_id}` : "Session recordings unconfigured"}
                    />
                    <StatusRow
                      label="Google PageSpeed Insights API"
                      connected={dashboard.integrations.pagespeed_api_configured}
                      detail={dashboard.integrations.pagespeed_api_configured ? "Server API key active" : "Using public rate-limit quota"}
                    />
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      )}

      {show("global") && globalCfg && (
        <div className="space-y-[14px]">
          <Card>
            <SectionTitle
              icon={<Globe className="h-4 w-4" />}
              aside={
                <Button size="sm" variant="primary" onClick={() => saveGlobal()} loading={savingGlobal}>
                  <Check className="h-3.5 w-3.5" /> Save Global SEO
                </Button>
              }
            >
              Website &amp; Default Metadata
            </SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Website / Brand Name</span>
                <input className={INPUT} value={globalCfg.brand_name} onChange={(e) => setGlobalCfg({ ...globalCfg, brand_name: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Canonical Domain URL</span>
                <input
                  className={INPUT}
                  value={globalCfg.canonical_domain}
                  placeholder={globalCfg.resolved_base_url}
                  onChange={(e) => setGlobalCfg({ ...globalCfg, canonical_domain: e.target.value })}
                />
              </label>
              <label className="block space-y-1.5 col-span-full">
                <span className="block text-sm font-medium">Default SEO Title</span>
                <input className={INPUT} value={globalCfg.default_title} onChange={(e) => setGlobalCfg({ ...globalCfg, default_title: e.target.value })} />
              </label>
              <label className="block space-y-1.5 col-span-full">
                <span className="block text-sm font-medium">Default Meta Description</span>
                <textarea
                  className={`${INPUT} h-auto min-h-20 py-2`}
                  value={globalCfg.default_description}
                  onChange={(e) => setGlobalCfg({ ...globalCfg, default_description: e.target.value })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Default Open Graph / Social Image</span>
                <input className={INPUT} value={globalCfg.default_og_image} onChange={(e) => setGlobalCfg({ ...globalCfg, default_og_image: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Default Social Image Alt Text</span>
                <input className={INPUT} value={globalCfg.default_og_image_alt} onChange={(e) => setGlobalCfg({ ...globalCfg, default_og_image_alt: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Default Language (BCP-47)</span>
                <input className={INPUT} value={globalCfg.default_language} placeholder="en-IN" onChange={(e) => setGlobalCfg({ ...globalCfg, default_language: e.target.value })} />
              </label>
            </div>
          </Card>

          <Card>
            <SectionTitle icon={<Code2 className="h-4 w-4" />}>Organization Structured Data</SectionTitle>
            <p className="-mt-2 mb-4 text-xs text-muted">
              Business details sync directly with Email &amp; site settings so nothing is duplicated. Leave blank if not applicable; nothing is fabricated.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Registered / Legal Company Name</span>
                <input
                  className={INPUT}
                  value={globalCfg.operator_name}
                  placeholder={`Schema name stays "${globalCfg.brand_name}"`}
                  onChange={(e) => setGlobalCfg({ ...globalCfg, operator_name: e.target.value })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Organization Logo URL</span>
                <input className={INPUT} value={globalCfg.org_logo_url} placeholder="/icon-512.png" onChange={(e) => setGlobalCfg({ ...globalCfg, org_logo_url: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Contact Email</span>
                <input className={INPUT} value={globalCfg.contact_email} onChange={(e) => setGlobalCfg({ ...globalCfg, contact_email: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Contact Phone</span>
                <input className={INPUT} value={globalCfg.operator_phone} onChange={(e) => setGlobalCfg({ ...globalCfg, operator_phone: e.target.value })} />
              </label>
              <label className="block space-y-1.5 col-span-full">
                <span className="block text-sm font-medium">Business Address</span>
                <input className={INPUT} value={globalCfg.operator_address} onChange={(e) => setGlobalCfg({ ...globalCfg, operator_address: e.target.value })} />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Founder Name</span>
                <input
                  className={INPUT}
                  value={globalCfg.org_founder_name}
                  placeholder="Same as a Blog Author name to link them"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, org_founder_name: e.target.value })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Founding Date</span>
                <input
                  className={INPUT}
                  value={globalCfg.org_founding_date}
                  placeholder="2025 or 2025-06"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, org_founding_date: e.target.value })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Other Names (comma separated)</span>
                <input
                  className={INPUT}
                  value={globalCfg.org_alternate_names.join(",")}
                  placeholder="Apply Alter"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, org_alternate_names: e.target.value.split(",") })}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Country Served · Support Languages</span>
                <span className="flex gap-2">
                  <input
                    className={`${INPUT} w-20`}
                    value={globalCfg.org_area_served}
                    placeholder="IN"
                    aria-label="Country served (2-letter code)"
                    onChange={(e) => setGlobalCfg({ ...globalCfg, org_area_served: e.target.value })}
                  />
                  <input
                    className={INPUT}
                    value={globalCfg.org_languages.join(",")}
                    placeholder="en,hi"
                    aria-label="Support languages (comma separated codes)"
                    onChange={(e) => setGlobalCfg({ ...globalCfg, org_languages: e.target.value.split(",") })}
                  />
                </span>
              </label>
              <label className="block space-y-1.5 col-span-full">
                <span className="block text-sm font-medium">Social &amp; Listing Profile URLs (one full https:// URL per line)</span>
                <textarea
                  className={`${INPUT} h-auto min-h-28 py-2 font-mono text-xs`}
                  value={socialUrlsText}
                  placeholder={"https://www.linkedin.com/company/applyalter\nhttps://x.com/applyalter\nhttps://www.instagram.com/applyalter\nhttps://www.youtube.com/@applyalter\nhttps://chromewebstore.google.com/detail/...\nhttps://www.producthunt.com/products/applyalter"}
                  onChange={(e) => setSocialUrlsText(e.target.value)}
                />
                <span className="block text-xs text-muted">
                  Becomes <code>sameAs</code>: it tells Google and AI assistants these profiles are the same company. Add only
                  profiles you own (social pages, Chrome Web Store, Product Hunt, Crunchbase, Wikidata).
                </span>
              </label>
            </div>
          </Card>

          <AuthorsEditor
            authors={globalCfg.authors || []}
            onChange={(authors) => setGlobalCfg({ ...globalCfg, authors })}
            onSave={() => saveGlobal()}
            saving={savingGlobal}
          />

          <Card>
            <SectionTitle icon={<Activity className="h-4 w-4" />}>Search Console Verification &amp; Analytics</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="seo-google-token" className="text-sm font-medium">
                    Google Site Verification Token
                  </label>
                  <a
                    href="https://search.google.com/search-console"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    Get token <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  id="seo-google-token"
                  className={INPUT}
                  value={globalCfg.google_verification}
                  placeholder="Token value only"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, google_verification: e.target.value })}
                />
                <p className="text-[11px] leading-relaxed text-muted">
                  Search Console → Add property → URL prefix → HTML tag → copy only the <code>content=&quot;...&quot;</code> value.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="seo-bing-token" className="text-sm font-medium">
                    Bing Verification Token
                  </label>
                  <a
                    href="https://www.bing.com/webmasters"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    Get token <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  id="seo-bing-token"
                  className={INPUT}
                  value={globalCfg.bing_verification}
                  placeholder="Token value only"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, bing_verification: e.target.value })}
                />
                <p className="text-[11px] leading-relaxed text-muted">
                  Bing Webmaster Tools → Add site → HTML Meta Tag → copy only the <code>content=&quot;...&quot;</code> value.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="seo-ga4-id" className="text-sm font-medium">
                    GA4 Measurement ID
                  </label>
                  <a
                    href="https://analytics.google.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    Get ID <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  id="seo-ga4-id"
                  className={INPUT}
                  value={globalCfg.ga4_measurement_id}
                  placeholder="G-XXXXXXXXXX"
                  onChange={(e) => setGlobalCfg({ ...globalCfg, ga4_measurement_id: e.target.value })}
                />
                <p className="text-[11px] leading-relaxed text-muted">
                  Google Analytics → Admin → Data streams → Web → copy the <code>G-...</code> Measurement ID.
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {show("redirects") && (
        <div className="space-y-[14px]">
          {redirDraft && (
            <Card>
              <SectionTitle
                icon={<ArrowRightLeft className="h-4 w-4" />}
                aside={
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setRedirDraft(null)}>Cancel</Button>
                    <Button size="sm" variant="primary" onClick={saveRedirect} loading={savingRedir}>
                      <Check className="h-3.5 w-3.5" /> Save Redirect
                    </Button>
                  </div>
                }
              >
                {redirDraft.id ? `Edit Redirect (${redirDraft.source_path})` : "New Redirect"}
              </SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Source Path</span>
                  <input className={INPUT} value={redirDraft.source_path} placeholder="/old-page" onChange={(e) => setRedirDraft({ ...redirDraft, source_path: e.target.value })} />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Destination URL</span>
                  <input className={INPUT} value={redirDraft.destination_url} placeholder="/new-page or https://..." onChange={(e) => setRedirDraft({ ...redirDraft, destination_url: e.target.value })} />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Status Code</span>
                  <Select className={INPUT} value={redirDraft.status_code} onChange={(e) => setRedirDraft({ ...redirDraft, status_code: Number(e.target.value) as 301 | 302 })}>
                    <option value={301}>301 — Permanent redirect</option>
                    <option value={302}>302 — Temporary redirect</option>
                  </Select>
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Note (optional)</span>
                  <input className={INPUT} value={redirDraft.note} placeholder="Reason for redirect" onChange={(e) => setRedirDraft({ ...redirDraft, note: e.target.value })} />
                </label>
                <label className="inline-flex items-center gap-2 text-sm col-span-full">
                  <input type="checkbox" checked={redirDraft.enabled} onChange={(e) => setRedirDraft({ ...redirDraft, enabled: e.target.checked })} />
                  Enabled (enforced server-side in Next.js middleware)
                </label>
              </div>
            </Card>
          )}

          <Card>
            <SectionTitle
              icon={<ArrowRightLeft className="h-4 w-4" />}
              aside={
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setRedirDraft({ source_path: "", destination_url: "", status_code: 301, enabled: true, note: "" })}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Redirect
                </Button>
              }
            >
              Redirect Manager
            </SectionTitle>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-56 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
                <input className={`${INPUT} pl-9`} value={redirSearch} onChange={(e) => setRedirSearch(e.target.value)} placeholder="Search source or destination..." />
              </div>
              <Select
                value={redirStatusFilter}
                onChange={(e) => setRedirStatusFilter(e.target.value as typeof redirStatusFilter)}
                aria-label="Filter redirects"
                className={`focus-ring h-10 rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold ${
                  redirStatusFilter !== "all" ? "border-[var(--green)] bg-[var(--mint)]" : "border-[var(--line)] bg-[var(--surface)]"
                }`}
              >
                <option value="all">All redirects</option>
                <option value="301">301 · permanent</option>
                <option value="302">302 · temporary</option>
                <option value="disabled">Disabled</option>
              </Select>
            </div>

            {!redirects ? (
              <Skeleton className="h-44 !rounded-xl" />
            ) : filteredRedirects.length === 0 ? (
              <EmptyState title="No redirects configured">Add 301 or 302 rules when migrating old URLs or changing page slugs.</EmptyState>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border">
                {filteredRedirects.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-semibold"><Url text={r.source_path} /></code>
                        <span className="text-muted">→</span>
                        <code className="text-muted"><Url text={r.destination_url} /></code>
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold">{r.status_code}</span>
                        {!r.enabled && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">Disabled</span>}
                        {r.chain_target && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">
                            <AlertTriangle className="h-3 w-3" /> Chains to {r.chain_target}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {r.hits} hit(s){r.last_hit_at ? ` · last ${r.last_hit_at}` : ""}{r.note ? ` · ${r.note}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => toggleRedirect(r)}>
                        {r.enabled ? "Disable" : "Enable"}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setRedirDraft({ ...r })}>
                        Edit
                      </Button>
                      <AsyncButton swap
                        type="button"
                        onClick={() => removeRedirect(r)}
                        title="Delete redirect"
                        className="focus-ring rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </AsyncButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {show("sitemap") && globalCfg && (
        <Card>
          <SectionTitle
            icon={<FileCode2 className="h-4 w-4" />}
            aside={
              <div className="flex items-center gap-2">
                <a
                  href="/sitemap.xml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium hover:bg-surface-2"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open /sitemap.xml
                </a>
                <Button
                  size="sm"
                  variant="primary"
                  loading={savingGlobal}
                  onClick={() => saveGlobal({ sitemap_enabled: !globalCfg.sitemap_enabled })}
                >
                  {globalCfg.sitemap_enabled ? "Disable Sitemap" : "Enable Sitemap"}
                </Button>
              </div>
            }
          >
            XML Sitemap Management
          </SectionTitle>
          <p className="-mt-2 mb-4 text-sm text-muted">
            Automatically includes only published, public, canonical, indexable pages. Drafts, private pages, and{" "}
            <code>noindex</code> pages are excluded automatically.
          </p>
          {!sitemap ? (
            <Skeleton className="h-40 !rounded-xl" />
          ) : sitemap.entries.length === 0 ? (
            <EmptyState title="Sitemap has 0 URLs">Sitemap may be disabled or all pages are set to draft/noindex.</EmptyState>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border text-sm">
              {sitemap.entries.map((e) => (
                <div key={e.url} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div>
                    <p className="font-medium">{e.title}</p>
                    <code className="text-xs text-muted"><Url text={e.url} /></code>
                  </div>
                  <div className="text-right text-xs text-muted tabular-nums">
                    <span>priority {e.priority} · {e.changeFrequency}</span>
                    <span className="block">updated {e.lastModified}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {show("indexing") && globalCfg && (
        <Card>
          <SectionTitle
            icon={<ShieldCheck className="h-4 w-4" />}
            aside={
              <div className="flex items-center gap-2">
                <a
                  href="/robots.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium hover:bg-surface-2"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open /robots.txt
                </a>
                <Button size="sm" variant="primary" onClick={() => saveGlobal()} loading={savingGlobal}>
                  <Check className="h-3.5 w-3.5" /> Save Indexing Rules
                </Button>
              </div>
            }
          >
            Indexing Defaults &amp; Robots.txt
          </SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Global Default Index Behavior</span>
              <Select
                className={INPUT}
                value={globalCfg.default_index ? "index" : "noindex"}
                onChange={(e) => setGlobalCfg({ ...globalCfg, default_index: e.target.value === "index" })}
              >
                <option value="index">Allow indexing (respect per-page settings)</option>
                <option value="noindex">Force noindex site-wide (staging / maintenance)</option>
              </Select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Global Default Follow Behavior</span>
              <Select
                className={INPUT}
                value={globalCfg.default_follow ? "follow" : "nofollow"}
                onChange={(e) => setGlobalCfg({ ...globalCfg, default_follow: e.target.value === "follow" })}
              >
                <option value="follow">follow</option>
                <option value="nofollow">nofollow</option>
              </Select>
            </label>
            <label className="block space-y-1.5 col-span-full">
              <span className="block text-sm font-medium">Additional Custom Robots.txt Rules (validated)</span>
              <textarea
                className={`${INPUT} h-auto min-h-24 py-2 font-mono text-xs`}
                value={globalCfg.robots_custom_rules}
                placeholder={"# Example:\nDisallow: /temp-promo"}
                onChange={(e) => setGlobalCfg({ ...globalCfg, robots_custom_rules: e.target.value })}
              />
              <span className="block text-xs text-muted">
                Private app/admin routes (<code>/api/</code>, <code>/admin</code>, <code>/dashboard</code>, etc.) remain protected automatically, and dangerous rules blocking <code>/</code> or static assets are rejected.
              </span>
            </label>
          </div>
          {sitemap && (
            <pre className="mt-5 overflow-x-auto rounded-xl border border-border bg-surface-2/40 p-4 text-xs">
              {`User-agent: *\nAllow: ${sitemap.robots.allow.join(", ")}\nDisallow: ${sitemap.robots.disallow.join(", ")}\n${sitemap.robots.custom_rules ? `\n${sitemap.robots.custom_rules}\n` : ""}${sitemap.robots.sitemap_url ? `\nSitemap: ${sitemap.robots.sitemap_url}` : ""}`}
            </pre>
          )}
        </Card>
      )}

      {show("schema") && (
        <div className="space-y-[14px]">
          <Card>
            <SectionTitle icon={<Code2 className="h-4 w-4" />}>Global Organization &amp; WebSite JSON-LD</SectionTitle>
            <p className="-mt-2 mb-3 text-xs text-muted">Live output as of the last save. Edit the details in Global SEO → Organization.</p>
            {orgJsonLdPreview && (
              <pre className="overflow-x-auto rounded-xl border border-border bg-surface-2/40 p-4 text-xs">
                {JSON.stringify(orgJsonLdPreview, null, 2)}
              </pre>
            )}
          </Card>

          <Card>
            <SectionTitle icon={<Code2 className="h-4 w-4" />}>Per-Page Schema Assignments</SectionTitle>
            <div className="divide-y divide-border rounded-xl border border-border text-sm">
              {pages.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div>
                    <span className="font-medium">{p.title}</span>{" "}
                    <code className="text-xs text-muted">{p.slug}</code>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs">
                      {p.schema_type || "None"}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => openCmsPageEditor(p.id, "seo")}>
                      Edit Schema
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {show("audit") && (
        <Card>
          <SectionTitle
            icon={<SearchCheck className="h-4 w-4" />}
            aside={
              <Button size="sm" variant="primary" onClick={runAudit} loading={runningAudit}>
                <RefreshCw className="h-3.5 w-3.5" /> Run Site Audit
              </Button>
            }
          >
            SEO Audit &amp; Validation Issues
          </SectionTitle>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value as typeof auditFilter)}
              aria-label="Filter issues"
              className={`focus-ring h-10 rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold ${
                auditFilter !== "all" ? "border-[var(--green)] bg-[var(--mint)]" : "border-[var(--line)] bg-[var(--surface)]"
              }`}
            >
              <option value="all">All issues</option>
              <option value="critical">Critical</option>
              <option value="warning">Warnings</option>
              <option value="recommendation">Recommendations</option>
            </Select>
            {auditRun && <span className="text-xs text-muted">Last run: {auditRun.ran_at}</span>}
          </div>

          {filteredIssues.length === 0 ? (
            <EmptyState title="No issues in this view">Run Site Audit or switch severity filter to review all recommendations.</EmptyState>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border">
              {filteredIssues.map((iss, idx) => (
                <div key={`${iss.page_id}-${iss.code}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {iss.severity === "critical" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger">
                          <AlertCircle className="h-3 w-3" /> Critical
                        </span>
                      ) : iss.severity === "warning" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
                          <AlertTriangle className="h-3 w-3" /> Warning
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                          <Info className="h-3 w-3" /> Recommendation
                        </span>
                      )}
                      <span className="font-medium">{iss.page_title}</span>
                      <code className="text-xs text-muted">{iss.slug}</code>
                    </div>
                    <p className="mt-1 text-muted">{iss.message}</p>
                  </div>
                  {iss.page_id && (
                    <Button size="sm" variant="secondary" onClick={() => openCmsPageEditor(iss.page_id!, "seo")}>
                      Fix in Editor
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {show("analytics") && (
        <AdminAnalyticsIntegrations
          globalCfg={globalCfg}
          onUpdateGlobal={saveGlobal}
        />
      )}

      {show("pagespeed") && (
        <AdminPageSpeedManager
          defaultUrl={globalCfg?.resolved_base_url || "/"}
          pages={pages}
        />
      )}
    </div>
  );
}

const EMPTY_AUTHOR: CmsAuthor = { slug: "", name: "", job_title: "", bio: "", photo_url: "", same_as: [], knows_about: [] };

/** Blog authors for bylines, /authors/<slug> pages and Person structured data. The first one is the default. */
function AuthorsEditor({
  authors,
  onChange,
  onSave,
  saving,
}: {
  authors: CmsAuthor[];
  onChange: (next: CmsAuthor[]) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const update = (i: number, patch: Partial<CmsAuthor>) => onChange(authors.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const makeDefault = (i: number) => onChange([authors[i], ...authors.filter((_, j) => j !== i)]);
  return (
    <Card>
      <SectionTitle
        icon={<Users className="h-4 w-4" />}
        aside={
          <div className="flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => onChange([...authors, { ...EMPTY_AUTHOR }])} disabled={authors.length >= 10}>
              <Plus className="h-3.5 w-3.5" /> Add author
            </Button>
            <Button size="sm" variant="primary" onClick={onSave} loading={saving}>
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          </div>
        }
      >
        Blog Authors
      </SectionTitle>
      <p className="-mt-2 mb-4 text-xs text-muted">
        Each author gets a public page at <code>/authors/&lt;slug&gt;</code>, a linked byline and Person structured data, which
        helps Google and AI search trust who wrote the article. The <strong>first author is the default</strong>: posts by
        &ldquo;ApplyAlter Editorial&rdquo; (or a blank author) are credited to them. Use real people and real profiles only.
      </p>
      {authors.length === 0 ? (
        <p className="text-sm text-muted">No authors yet. Posts show a plain-text byline.</p>
      ) : (
        <div className="space-y-4">
          {authors.map((a, i) => (
            <div key={i} className="rounded-xl border border-border p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {a.name || "New author"}
                  {i === 0 && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">Default</span>}
                </p>
                <div className="flex gap-1.5">
                  {i > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => makeDefault(i)}>
                      Make default
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => onChange(authors.filter((_, j) => j !== i))} aria-label={`Remove ${a.name || "author"}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Name (must match the post&apos;s Author field)</span>
                  <input className={INPUT} value={a.name} onChange={(e) => update(i, { name: e.target.value })} />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">URL slug</span>
                  <input
                    className={INPUT}
                    value={a.slug}
                    placeholder="auto from name"
                    onChange={(e) => update(i, { slug: e.target.value })}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Job title / role</span>
                  <input className={INPUT} value={a.job_title} placeholder="Founder, ApplyAlter" onChange={(e) => update(i, { job_title: e.target.value })} />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Photo URL</span>
                  <input className={INPUT} value={a.photo_url} placeholder="/api/public/media/12" onChange={(e) => update(i, { photo_url: e.target.value })} />
                </label>
                <label className="block space-y-1.5 col-span-full">
                  <span className="block text-sm font-medium">Bio (experience, why you know this topic)</span>
                  <textarea
                    className={`${INPUT} h-auto min-h-20 py-2`}
                    value={a.bio}
                    maxLength={1500}
                    onChange={(e) => update(i, { bio: e.target.value })}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Profile URLs (LinkedIn, X, GitHub… one per line)</span>
                  <textarea
                    className={`${INPUT} h-auto min-h-20 py-2 font-mono text-xs`}
                    value={a.same_as.join("\n")}
                    placeholder="https://www.linkedin.com/in/your-name"
                    onChange={(e) => update(i, { same_as: e.target.value.split("\n") })}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-sm font-medium">Topics they write about (comma separated)</span>
                  <textarea
                    className={`${INPUT} h-auto min-h-20 py-2`}
                    value={a.knows_about.join(",")}
                    placeholder="ATS resumes, Job search in India, Interview prep"
                    onChange={(e) => update(i, { knows_about: e.target.value.split(",") })}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Metric({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)]">
      <span className="text-[13px] text-[var(--grey)]">{label}</span>
      <p className="mt-2.5 text-[34px] font-light leading-none tracking-[-0.035em] tabular-nums min-[1440px]:text-[40px]">{value}</p>
      <span className="mt-2.5 inline-block max-w-full truncate rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[12px] font-bold text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]">{sub}</span>
    </div>
  );
}

function IssueList({ title, items }: { title: string; items: { id: number; slug: string; title: string }[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="font-medium">{title} ({items.length})</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {items.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => openCmsPageEditor(p.id, "seo")}
            className="rounded-lg bg-surface-2 px-2 py-1 text-xs transition hover:text-foreground underline-offset-2 hover:underline"
          >
            {p.title} ({p.slug})
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusRow({ label, connected, detail }: { label: string; connected: boolean; detail: string }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl border border-border bg-surface-2/30 p-3.5 sm:flex-row sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        <p className="mt-0.5 text-xs text-muted">{detail}</p>
      </div>
      <span
        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
          connected
            ? "bg-success-soft text-success"
            : "bg-surface-2 text-muted"
        }`}
      >
        {connected ? "Connected" : "Not connected"}
      </span>
    </div>
  );
}
