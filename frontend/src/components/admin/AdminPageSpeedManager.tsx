"use client";

import {
  AlertTriangle,
  Gauge,
  Laptop,
  Play,
  RefreshCw,
  Smartphone,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, EmptyState, ErrorBox, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import type { CmsPage, PageSpeedAnalysisResult, PageSpeedStrategyReport } from "@/lib/types";
import { Select } from "@/components/Select";

const INPUT =
  "focus-ring h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm transition placeholder:text-muted/70 focus:border-accent";

interface AdminPageSpeedManagerProps {
  defaultUrl: string;
  pages: CmsPage[];
}

export function AdminPageSpeedManager({ defaultUrl, pages }: AdminPageSpeedManagerProps) {
  const [url, setUrl] = useState<string>(defaultUrl || "/");
  const [strategy, setStrategy] = useState<"mobile" | "desktop">("mobile");
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<PageSpeedAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toast = useToast();

  async function handleRunAudit() {
    let target = url.trim();
    if (!target) target = "/";
    setLoading(true);
    setError(null);
    try {
      const res = await api.admin.runPageSpeed(target);
      setResult(res);
      toast("PageSpeed analysis completed");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "PageSpeed analysis failed";
      setError(msg);
      toast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  const currentReport: PageSpeedStrategyReport | undefined =
    strategy === "mobile" ? result?.reports.mobile : result?.reports.desktop;

  return (
    <div className="space-y-6">
      <Card>
        <SectionTitle icon={<Gauge className="h-4 w-4" />}>
          Google PageSpeed Insights &amp; Core Web Vitals
        </SectionTitle>

        <p className="-mt-2 mb-4 text-xs text-muted">
          Analyze real Lighthouse performance, accessibility, best practices, and SEO scores directly from Google.
          Audits run strictly on-demand to preserve server resources.
        </p>

        <ErrorBox message={error} />

        <div className="grid gap-3 sm:grid-cols-12">
          {/* URL select or custom input */}
          <div className="sm:col-span-8">
            <label className="block space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">Target Page URL / Slug</span>
              <div className="flex gap-2">
                <input
                  className={INPUT}
                  value={url}
                  placeholder="https://applyalter.com/ or /resume-builder"
                  onChange={(e) => setUrl(e.target.value)}
                />
                {pages.length > 0 && (
                  <Select
                    aria-label="Preset pages"
                    className="focus-ring shrink-0 rounded-xl border border-border bg-surface px-2 text-xs font-medium text-foreground max-w-[140px]"
                    onChange={(e) => {
                      if (e.target.value) setUrl(e.target.value);
                    }}
                    value=""
                  >
                    <option value="" disabled>
                      Presets…
                    </option>
                    <option value="/">Homepage (/)</option>
                    {pages.map((p) => (
                      <option key={p.id} value={p.slug}>
                        {p.title} ({p.slug})
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </label>
          </div>

          <div className="flex items-end gap-2 sm:col-span-4">
            <Button
              className="w-full"
              variant="primary"
              onClick={handleRunAudit}
              loading={loading}
              disabled={loading}
            >
              <Play className="h-3.5 w-3.5" /> Run PageSpeed Audit
            </Button>
          </div>
        </div>
      </Card>

      {/* Results View */}
      {loading ? (
        <Card>
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <RefreshCw className="h-8 w-8 animate-spin text-accent" />
            <h4 className="mt-4 text-sm font-semibold text-foreground">Running Google Lighthouse Analysis…</h4>
            <p className="mt-1 text-xs text-muted">
              Querying Google PageSpeed Insights API for mobile and desktop environments.
            </p>
          </div>
        </Card>
      ) : currentReport ? (
        <div className="space-y-6">
          {/* Strategy Switcher */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded-xl border border-border bg-surface p-1">
              <button
                type="button"
                onClick={() => setStrategy("mobile")}
                className={`focus-ring inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  strategy === "mobile"
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> Mobile
              </button>
              <button
                type="button"
                onClick={() => setStrategy("desktop")}
                className={`focus-ring inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  strategy === "desktop"
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Laptop className="h-3.5 w-3.5" /> Desktop
              </button>
            </div>

            <span className="text-xs text-muted">
              Analyzed: <code className="font-mono text-foreground">{currentReport.final_url || result?.url}</code>
            </span>
          </div>

          {/* Scores Overview */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <ScoreCard label="Performance" score={currentReport.scores.performance} />
            <ScoreCard label="Accessibility" score={currentReport.scores.accessibility} />
            <ScoreCard label="Best Practices" score={currentReport.scores.best_practices} />
            <ScoreCard label="SEO" score={currentReport.scores.seo} />
          </div>

          {/* Core Web Vitals */}
          <Card>
            <SectionTitle icon={<Zap className="h-4 w-4" />}>
              Core Web Vitals &amp; Loading Experience ({strategy})
            </SectionTitle>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <VitalCard
                name="LCP"
                title="Largest Contentful Paint"
                item={currentReport.vitals.lcp}
                target="< 2.5s"
              />
              <VitalCard
                name="CLS"
                title="Cumulative Layout Shift"
                item={currentReport.vitals.cls}
                target="< 0.1"
              />
              <VitalCard
                name="INP"
                title="Interaction to Next Paint"
                item={currentReport.vitals.inp}
                target="< 200ms"
              />
              <VitalCard
                name="FCP"
                title="First Contentful Paint"
                item={currentReport.vitals.fcp}
                target="< 1.8s"
              />
              <VitalCard
                name="TTFB"
                title="Time to First Byte"
                item={currentReport.vitals.ttfb}
                target="< 800ms"
              />
            </div>
          </Card>

          {/* Performance Opportunities */}
          {currentReport.opportunities && currentReport.opportunities.length > 0 && (
            <Card>
              <SectionTitle icon={<AlertTriangle className="h-4 w-4" />}>
                Optimization Opportunities ({currentReport.opportunities.length})
              </SectionTitle>
              <div className="divide-y divide-border rounded-xl border border-border">
                {currentReport.opportunities.map((opp, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div>
                      <p className="font-medium text-foreground">{opp.title}</p>
                      {opp.display && <p className="mt-0.5 text-xs text-muted">{opp.display}</p>}
                    </div>
                    {opp.savings_ms > 0 && (
                      <span className="shrink-0 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        ~{opp.savings_ms} ms potential savings
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      ) : (
        <EmptyState title="No PageSpeed audit run yet">
          Enter a page path or URL above and click &ldquo;Run PageSpeed Audit&rdquo; to test real mobile and desktop
          performance via Google Lighthouse.
        </EmptyState>
      )}
    </div>
  );
}

function ScoreCard({ label, score }: { label: string; score: number | null }) {
  const num = score != null ? Math.round(score * 100) : null;
  const isGood = num != null && num >= 90;
  const isAvg = num != null && num >= 50 && num < 90;
  const isPoor = num != null && num < 50;

  const colorClass = isGood
    ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5"
    : isAvg
    ? "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/5"
    : isPoor
    ? "text-red-600 dark:text-red-400 border-red-500/30 bg-red-500/5"
    : "text-muted border-border bg-surface";

  return (
    <div className={`rounded-2xl border p-5 text-center transition ${colorClass}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight">
        {num != null ? num : "—"}
      </p>
      <p className="mt-1 text-[11px] text-muted">
        {isGood ? "Good (90-100)" : isAvg ? "Needs Improvement (50-89)" : isPoor ? "Poor (0-49)" : "Unmeasured"}
      </p>
    </div>
  );
}

function VitalCard({
  name,
  title,
  item,
  target,
}: {
  name: string;
  title: string;
  item: { label: string; display: string; score: number | null } | null;
  target: string;
}) {
  const displayVal = item?.display || "—";
  const score = item?.score;
  const isGood = score != null && score >= 0.9;
  const isAvg = score != null && score >= 0.5 && score < 0.9;

  return (
    <div className="rounded-xl border border-border bg-surface-2/20 p-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs font-bold text-foreground">{name}</span>
        {score != null && (
          <span
            className={`h-2 w-2 rounded-full ${
              isGood ? "bg-emerald-500" : isAvg ? "bg-amber-500" : "bg-red-500"
            }`}
          />
        )}
      </div>
      <p className="mt-1 truncate text-[11px] text-muted" title={title}>
        {title}
      </p>
      <p className="mt-1 text-base font-bold tabular-nums text-foreground">{displayVal}</p>
      <p className="mt-0.5 text-[10px] text-muted">Target: {target}</p>
    </div>
  );
}
