"use client";

import { Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { AdminSeoManager } from "@/components/admin/AdminSeoManager";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { openCmsPageEditor } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { CmsPage, SeoDashboardData, SeoRedirect } from "@/lib/types";

type SeoView = "table" | "advanced";
type FilterChip = "all" | "issues" | "redirects";

export function AdminSeoWorkspace() {
  const [view, setView] = useState<SeoView>("table");
  const [chip, setChip] = useState<FilterChip>("all");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [redirects, setRedirects] = useState<SeoRedirect[]>([]);
  const [dashboard, setDashboard] = useState<SeoDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, r, d] = await Promise.allSettled([
        api.admin.cmsPages(),
        api.admin.seoRedirects(),
        api.admin.seoDashboard(),
      ]);
      if (p.status === "fulfilled") setPages(p.value.pages);
      if (r.status === "fulfilled") setRedirects(r.value.redirects);
      if (d.status === "fulfilled") setDashboard(d.value);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load SEO data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAdminRefresh(load);

  const filteredPages = useMemo(() => {
    const term = q.trim().toLowerCase();
    return pages.filter((p) => {
      const issueCount = p.audit?.issues?.length ?? 0;
      if (chip === "issues" && issueCount === 0) return false;
      if (term) {
        const hay = `${p.title} ${p.slug} ${p.seo_title || ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [pages, chip, q]);

  const filteredRedirects = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return redirects;
    return redirects.filter((r) => `${r.source_path} ${r.destination_url}`.toLowerCase().includes(term));
  }, [redirects, q]);

  const totalIssues = useMemo(
    () => pages.reduce((acc, p) => acc + (p.audit?.issues?.length ?? 0), 0),
    [pages],
  );
  const pagesWithIssues = useMemo(
    () => pages.filter((p) => (p.audit?.issues?.length ?? 0) > 0).length,
    [pages],
  );

  const switcher = (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
      <div className="inline-flex gap-1 rounded-[9px] bg-[var(--surface-2)] p-0.5">
        <button
          type="button"
          onClick={() => setView("table")}
          className={`focus-ring rounded-[7px] px-3 py-1 text-[12.5px] font-semibold transition ${
            view === "table"
              ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
              : "text-[var(--grey)] hover:text-[var(--ink)]"
          }`}
        >
          Health &amp; Pages
        </button>
        <button
          type="button"
          onClick={() => setView("advanced")}
          className={`focus-ring rounded-[7px] px-3 py-1 text-[12.5px] font-semibold transition ${
            view === "advanced"
              ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
              : "text-[var(--grey)] hover:text-[var(--ink)]"
          }`}
        >
          Setup &amp; Analytics
        </button>
      </div>
      <span className="text-[12px] text-[var(--grey)]">
        {view === "table"
          ? "Audit scores, missing meta & 301 redirects"
          : "Global SEO, sitemap, schema, GA4 & PageSpeed"}
      </span>
    </div>
  );

  if (view === "advanced") {
    return (
      <div className="space-y-4">
        {switcher}
        <AdminSeoManager />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {switcher}
      <ErrorBox message={error} />

      {/* Compact health KPI strip */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-[16px] bg-[var(--deep)] p-4 text-white">
          <p className="text-[12.5px] text-[var(--on-deep-muted)]">Indexed / Sitemap URLs</p>
          <p className="mt-1.5 text-[28px] font-light leading-none tabular-nums">
            {dashboard ? dashboard.stats.sitemap_urls : "—"}
          </p>
          <span className="mt-1.5 inline-block text-[11.5px] text-[var(--on-deep-accent)]">
            {dashboard ? `${dashboard.stats.published_pages} published pages` : "Loading"}
          </span>
        </div>
        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12.5px] text-[var(--grey)]">Pages with issues</p>
          <p className="mt-1.5 text-[28px] font-light leading-none text-[var(--ink)] tabular-nums">{pagesWithIssues}</p>
          <span className="mt-1.5 inline-block text-[11.5px] text-[var(--grey)]">{totalIssues} total audit issues</span>
        </div>
        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12.5px] text-[var(--grey)]">Missing metadata</p>
          <p className="mt-1.5 text-[28px] font-light leading-none text-[var(--ink)] tabular-nums">
            {dashboard ? dashboard.stats.missing_seo_titles + dashboard.stats.missing_meta_descriptions : "—"}
          </p>
          <span className="mt-1.5 inline-block text-[11.5px] text-[var(--grey)]">
            {dashboard ? `${dashboard.stats.duplicate_seo_titles} duplicate titles` : "Checking"}
          </span>
        </div>
        <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12.5px] text-[var(--grey)]">Active redirects</p>
          <p className="mt-1.5 text-[28px] font-light leading-none text-[var(--ink)] tabular-nums">
            {redirects.filter((r) => r.enabled).length}
          </p>
          <span className="mt-1.5 inline-block text-[11.5px] text-[var(--grey)]">{redirects.length} total rules</span>
        </div>
      </div>

      {/* Single clean table-first SEO card */}
      <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-[360px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--grey)]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search URL, title, or redirect..."
              className="focus-ring h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--off)] pr-3 pl-9 text-[13px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `All pages (${pages.length})`],
                ["issues", `Issues only (${pagesWithIssues})`],
                ["redirects", `Redirects (${redirects.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setChip(id)}
                className={`focus-ring rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition ${
                  chip === id
                    ? "bg-[var(--deep)] text-white"
                    : "border border-[var(--line)] bg-[var(--off)] text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <Skeleton className="h-64 !rounded-xl" />
        ) : chip === "redirects" ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[11px] font-bold tracking-wide text-[var(--grey)] uppercase">
                  <th className="pb-2.5 pr-3">From</th>
                  <th className="pb-2.5 pr-3">To</th>
                  <th className="pb-2.5 pr-3">Code</th>
                  <th className="pb-2.5 pr-3">Status</th>
                  <th className="pb-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredRedirects.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-[var(--grey)]">
                      No redirects match your search.
                    </td>
                  </tr>
                ) : (
                  filteredRedirects.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 pr-3 font-mono text-[12.5px] text-[var(--ink)]">{r.source_path}</td>
                      <td className="py-3 pr-3 font-mono text-[12.5px] text-[var(--grey)]">{r.destination_url}</td>
                      <td className="py-3 pr-3 font-semibold">{r.status_code}</td>
                      <td className="py-3 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            r.enabled ? "bg-success-soft text-success" : "bg-[var(--surface-2)] text-[var(--grey)]"
                          }`}
                        >
                          {r.enabled ? "Active" : "Paused"}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <Button size="sm" variant="ghost" onClick={() => setView("advanced")}>
                          Manage
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[11px] font-bold tracking-wide text-[var(--grey)] uppercase">
                  <th className="pb-2.5 pr-3">Page</th>
                  <th className="pb-2.5 pr-3">Status</th>
                  <th className="pb-2.5 pr-3">Issues</th>
                  <th className="pb-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredPages.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-sm text-[var(--grey)]">
                      No pages match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredPages.map((p) => {
                    const count = p.audit?.issues?.length ?? 0;
                    return (
                      <tr key={p.id}>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-[var(--ink)]">{p.title}</div>
                          <div className="font-mono text-[12px] text-[var(--grey)]">{p.slug}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              p.status === "published" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              count > 0 ? "bg-warning-soft text-warning" : "bg-success-soft text-success"
                            }`}
                          >
                            {count > 0 ? `${count} issue${count === 1 ? "" : "s"}` : "Clean"}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <Button size="sm" variant="secondary" onClick={() => openCmsPageEditor(p.id, "seo")}>
                            Edit SEO
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
