"use client";

import { Url } from "@/components/Url";
import {
  BarChart3,
  Check,
  ExternalLink,
  Search,
  Send,
  Shield,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { Ga4ReportResult, SearchConsoleStatusResult, SeoGlobalConfig } from "@/lib/types";
import { Select } from "@/components/Select";

const INPUT =
  "focus-ring h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm transition placeholder:text-muted focus:border-accent";

interface AdminAnalyticsIntegrationsProps {
  globalCfg: SeoGlobalConfig | null;
  onUpdateGlobal: (patch: Partial<SeoGlobalConfig>) => Promise<void>;
}

export function AdminAnalyticsIntegrations({
  globalCfg,
  onUpdateGlobal,
}: AdminAnalyticsIntegrationsProps) {
  const [ga4Days, setGa4Days] = useState<number>(30);
  const [ga4Report, setGa4Report] = useState<Ga4ReportResult | null>(null);
  const [ga4RefreshedAt, setGa4RefreshedAt] = useState<Date | null>(null);
  const [loadingGa4, setLoadingGa4] = useState<boolean>(false);

  const [gscStatus, setGscStatus] = useState<SearchConsoleStatusResult | null>(null);
  const [submittingGsc, setSubmittingGsc] = useState<boolean>(false);

  // Local draft for script integration inputs
  const [ga4Id, setGa4Id] = useState("");
  const [ga4PropId, setGa4PropId] = useState("");
  const [gtmId, setGtmId] = useState("");
  const [clarityId, setClarityId] = useState("");
  const [indexNowKey, setIndexNowKey] = useState("");
  const [submittingIndexNow, setSubmittingIndexNow] = useState(false);
  const [cookieConsentRequired, setCookieConsentRequired] = useState(false);
  const [ga4RespectConsent, setGa4RespectConsent] = useState(true);
  const [savingScripts, setSavingScripts] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (globalCfg) {
      setGa4Id(globalCfg.ga4_measurement_id || "");
      setGa4PropId(globalCfg.ga4_property_id || "");
      setGtmId(globalCfg.gtm_container_id || "");
      setClarityId(globalCfg.clarity_project_id || "");
      setIndexNowKey(globalCfg.indexnow_key || "");
      setCookieConsentRequired(Boolean(globalCfg.cookie_consent_required));
      setGa4RespectConsent(globalCfg.ga4_respect_consent ?? true);
    }
  }, [globalCfg]);

  const loadGa4 = useCallback(async (days: number) => {
    setLoadingGa4(true);
    setError(null);
    try {
      const rep = await api.admin.ga4Report(days);
      setGa4Report(rep);
      setGa4RefreshedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load GA4 analytics");
    } finally {
      setLoadingGa4(false);
    }
  }, []);

  const loadGsc = useCallback(async () => {
    try {
      const res = await api.admin.searchConsoleStatus();
      setGscStatus(res);
    } catch {
      // non-blocking
    }
  }, []);

  useEffect(() => {
    loadGa4(ga4Days);
    loadGsc();
  }, [ga4Days, loadGa4, loadGsc]);
  useAdminRefresh(() => Promise.all([loadGa4(ga4Days), loadGsc()]));

  async function handleSaveScripts() {
    setSavingScripts(true);
    setError(null);
    try {
      await onUpdateGlobal({
        ga4_measurement_id: ga4Id.trim(),
        ga4_property_id: ga4PropId.trim(),
        gtm_container_id: gtmId.trim(),
        clarity_project_id: clarityId.trim(),
        indexnow_key: indexNowKey.trim(),
        cookie_consent_required: cookieConsentRequired,
        ga4_respect_consent: ga4RespectConsent,
      });
      toast("Analytics & tracking settings saved");
      loadGa4(ga4Days);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSavingScripts(false);
    }
  }

  async function handleSubmitSitemap() {
    setSubmittingGsc(true);
    try {
      const res = await api.admin.submitSearchConsoleSitemap();
      toast(`Sitemap submitted to Search Console: ${res.submitted}`);
      loadGsc();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to submit sitemap to Google", "error");
    } finally {
      setSubmittingGsc(false);
    }
  }

  function handleGenerateIndexNowKey() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    setIndexNowKey(hex);
  }

  async function handleSubmitIndexNow() {
    setSubmittingIndexNow(true);
    try {
      if (indexNowKey.trim() && indexNowKey.trim() !== (globalCfg?.indexnow_key || "")) {
        await onUpdateGlobal({ indexnow_key: indexNowKey.trim() });
      }
      const res = await api.admin.submitIndexNow();
      toast(`Submitted ${res.submitted_count} URLs to IndexNow`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to submit URLs to IndexNow", "error");
    } finally {
      setSubmittingIndexNow(false);
    }
  }

  return (
    <div className="space-y-6">
      <ErrorBox message={error} />

      {/* Integration Status Highlights */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatusPill
          label="GA4 Tracking"
          connected={Boolean(globalCfg?.ga4_measurement_id)}
          sub={globalCfg?.ga4_measurement_id || "Unconfigured"}
        />
        <StatusPill
          label="GA4 Reporting API"
          connected={Boolean(ga4Report?.connected)}
          sub={ga4Report?.connected ? "Connected" : "Requires Service Account"}
        />
        <StatusPill
          label="Search Console"
          connected={Boolean(gscStatus?.verification_meta_set)}
          sub={gscStatus?.verification_meta_set ? "Meta Verified" : "Verification missing"}
        />
        <StatusPill
          label="Tag Manager"
          connected={Boolean(globalCfg?.gtm_container_id)}
          sub={globalCfg?.gtm_container_id || "Unconfigured"}
        />
      </div>

      {/* GA4 Real Data Dashboard */}
      <Card>
        <SectionTitle
          icon={<BarChart3 className="h-4 w-4" />}
          aside={
            <div className="flex items-center gap-2">
              <Select
                aria-label="Reporting Range"
                className="focus-ring rounded-xl border border-border bg-surface px-2.5 py-1 text-xs font-medium text-foreground"
                value={ga4Days}
                onChange={(e) => setGa4Days(Number(e.target.value))}
                disabled={loadingGa4}
              >
                <option value={7}>Last 7 days</option>
                <option value={14}>Last 14 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </Select>
              <AdminRefreshButton
                onRefresh={() => loadGa4(ga4Days)}
                lastRefreshedAt={ga4RefreshedAt}
                label="Refresh"
                loading={loadingGa4}
                ariaLabel="Refresh GA4 analytics"
              />
            </div>
          }
        >
          Google Analytics 4 (GA4) Performance
        </SectionTitle>

        {loadingGa4 && !ga4Report ? (
          <Skeleton className="h-48 !rounded-xl" />
        ) : ga4Report?.connected && ga4Report.summary ? (
          <div className="space-y-6">
            {/* Real metric numbers from Google Analytics 4 Data API */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <MetricCard label="Active Visitors" value={ga4Report.summary.visitors} sub="Total unique users" />
              <MetricCard label="Sessions" value={ga4Report.summary.sessions} sub="Visits across all devices" />
              <MetricCard label="Page Views" value={ga4Report.summary.page_views} sub="Total screens loaded" />
              <MetricCard label="Key Conversions" value={ga4Report.summary.conversions} sub="Tracked event goals" />
            </div>

            {/* Breakdown Grids */}
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Traffic Sources */}
              <div className="rounded-xl border border-border bg-surface-2/20 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Traffic Sources (Default Channels)</p>
                {ga4Report.traffic_sources && ga4Report.traffic_sources.length > 0 ? (
                  <div className="mt-3 divide-y divide-border text-sm">
                    {ga4Report.traffic_sources.map((ts, i) => (
                      <div key={i} className="flex items-center justify-between py-2">
                        <span className="font-medium text-foreground">{ts.sessionDefaultChannelGroup || "(direct)"}</span>
                        <div className="flex items-center gap-4 text-xs text-muted">
                          <span>{ts.sessions.toLocaleString()} sessions</span>
                          <span className="font-semibold text-foreground">{ts.totalUsers.toLocaleString()} users</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">No channel data recorded in this timeframe.</p>
                )}
              </div>

              {/* Top Landing Pages */}
              <div className="rounded-xl border border-border bg-surface-2/20 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Top Landing Pages</p>
                {ga4Report.top_landing_pages && ga4Report.top_landing_pages.length > 0 ? (
                  <div className="mt-3 divide-y divide-border text-sm">
                    {ga4Report.top_landing_pages.map((lp, i) => (
                      <div key={i} className="flex items-center justify-between py-2">
                        <span className="truncate font-mono text-xs text-foreground max-w-[200px] sm:max-w-[280px]" title={lp.landingPagePlusQueryString}>
                          {lp.landingPagePlusQueryString}
                        </span>
                        <div className="flex items-center gap-4 text-xs text-muted shrink-0">
                          <span>{lp.sessions.toLocaleString()} sessions</span>
                          <span className="font-semibold text-foreground">{lp.screenPageViews.toLocaleString()} views</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">No landing page data recorded in this timeframe.</p>
                )}
              </div>

              {/* Devices & Geography */}
              <div className="rounded-xl border border-border bg-surface-2/20 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Device Breakdown</p>
                {ga4Report.devices && ga4Report.devices.length > 0 ? (
                  <div className="mt-3 divide-y divide-border text-sm">
                    {ga4Report.devices.map((d, i) => (
                      <div key={i} className="flex items-center justify-between py-2">
                        <span className="capitalize font-medium text-foreground">{d.deviceCategory}</span>
                        <span className="text-xs font-semibold text-foreground">{d.sessions.toLocaleString()} sessions</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">No device breakdown recorded.</p>
                )}
              </div>

              {/* Conversion Events */}
              <div className="rounded-xl border border-border bg-surface-2/20 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Conversion &amp; Key User Actions</p>
                {ga4Report.conversion_events && ga4Report.conversion_events.length > 0 ? (
                  <div className="mt-3 divide-y divide-border text-sm">
                    {ga4Report.conversion_events.map((ev, i) => (
                      <div key={i} className="flex items-center justify-between py-2">
                        <code className="rounded bg-surface px-1.5 py-0.5 text-xs text-foreground font-mono">{ev.eventName}</code>
                        <span className="text-xs font-semibold text-foreground">{ev.eventCount.toLocaleString()} events</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">No custom conversion actions logged yet.</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-border bg-surface-2/20 p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
              <BarChart3 className="h-6 w-6" />
            </div>
            <h4 className="mt-3 text-sm font-semibold text-foreground">GA4 Reporting API Not Connected</h4>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted">
              {ga4Report?.reason ||
                "Configure your numeric GA4 Property ID and add your Google Cloud Service Account JSON in Admin keys. ApplyAlter strictly displays real data directly from Google APIs — never simulated or synthetic numbers."}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <a
                href="#keys"
                className="focus-ring inline-flex items-center gap-1.5 rounded-[12px] border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface-hover"
              >
                Configure Service Account in Keys
              </a>
            </div>
          </div>
        )}
      </Card>

      {/* Google Search Console & Sitemap Submission */}
      <Card>
        <SectionTitle
          icon={<Search className="h-4 w-4" />}
          aside={
            <Button
              size="sm"
              variant="primary"
              onClick={handleSubmitSitemap}
              loading={submittingGsc}
              disabled={!globalCfg?.sitemap_enabled}
            >
              <Send className="h-3.5 w-3.5" /> Submit Sitemap to Google
            </Button>
          }
        >
          Google Search Console Integration
        </SectionTitle>

        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface-2/20 p-3.5">
              <p className="text-xs text-muted">Public Sitemap Endpoint</p>
              <div className="mt-1 flex items-center justify-between">
                <code className="text-xs font-semibold text-foreground">
                  {gscStatus?.sitemap_url || `${globalCfg?.resolved_base_url || ""}/sitemap.xml`}
                </code>
                <a
                  href="/sitemap.xml"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-accent underline hover:opacity-80"
                >
                  View <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-2/20 p-3.5">
              <p className="text-xs text-muted">Search Console Ownership Verification</p>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">
                  {gscStatus?.verification_meta_set ? "HTML Meta Tag Verified" : "Token Not Set"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    gscStatus?.verification_meta_set
                      ? "bg-success-soft text-success"
                      : "bg-surface-2 text-muted"
                  }`}
                >
                  {gscStatus?.verification_meta_set ? "Active" : "Action Needed"}
                </span>
              </div>
            </div>
          </div>

          {gscStatus?.sitemaps && gscStatus.sitemaps.length > 0 && (
            <div className="rounded-xl border border-border bg-surface p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Search Console Sitemaps Status</p>
              <div className="mt-2 divide-y divide-border text-xs">
                {gscStatus.sitemaps.map((sm, i) => (
                  <div key={i} className="flex items-center justify-between py-1.5">
                    <Url className="font-mono" text={sm.path} />
                    <span className="text-muted">Last submitted: {sm.lastSubmitted || "Recent"}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Third-Party Scripts & Consent Settings */}
      <Card>
        <SectionTitle
          icon={<Shield className="h-4 w-4" />}
          aside={
            <Button size="sm" variant="primary" onClick={handleSaveScripts} loading={savingScripts}>
              <Check className="h-3.5 w-3.5" /> Save Integrations
            </Button>
          }
        >
          Third-Party Tracking &amp; Privacy Controls
        </SectionTitle>

        <p className="-mt-2 mb-4 text-xs text-muted">
          All client scripts run cleanly without blocking page rendering. Keys and private credentials stay server-side.
        </p>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-ga4-id" className="text-sm font-medium">GA4 Measurement ID</label>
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
              id="ai-ga4-id"
              className={INPUT}
              value={ga4Id}
              placeholder="G-XXXXXXXXXX"
              onChange={(e) => setGa4Id(e.target.value)}
            />
            <span className="block text-[11px] text-muted">
              Google Analytics → Admin → Data streams → Web stream (`G-...`). Client-side tracker tag.
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-ga4-prop" className="text-sm font-medium">GA4 Numeric Property ID</label>
              <a
                href="https://analytics.google.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                Get Property ID <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="ai-ga4-prop"
              className={INPUT}
              value={ga4PropId}
              placeholder="e.g. 391204859"
              onChange={(e) => setGa4PropId(e.target.value)}
            />
            <span className="block text-[11px] text-muted">
              Google Analytics → Admin → Property Settings → numeric Property ID (for backend Data API metrics).
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-gtm-id" className="text-sm font-medium">Google Tag Manager Container ID</label>
              <a
                href="https://tagmanager.google.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                Get ID <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="ai-gtm-id"
              className={INPUT}
              value={gtmId}
              placeholder="GTM-XXXXXXX"
              onChange={(e) => setGtmId(e.target.value)}
            />
            <span className="block text-[11px] text-muted">
              Tag Manager → Workspace top bar (`GTM-...`). Loads container script and noscript iframe.
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-clarity-id" className="text-sm font-medium">Microsoft Clarity Project ID</label>
              <a
                href="https://clarity.microsoft.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                Get ID <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="ai-clarity-id"
              className={INPUT}
              value={clarityId}
              placeholder="e.g. n1b8c2d3"
              onChange={(e) => setClarityId(e.target.value)}
            />
            <span className="block text-[11px] text-muted">
              Clarity → Select project → Settings → Overview → Project ID. Enables heatmaps &amp; session recordings.
            </span>
          </div>

          <div className="block space-y-1.5 col-span-full">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-sm font-medium">IndexNow Key (Bing, Yandex, Naver)</span>
              <a
                href="https://www.bing.com/indexnow/getstarted"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                How IndexNow works <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                className={`${INPUT} min-w-[220px] flex-1 font-mono`}
                value={indexNowKey}
                placeholder="32-char alphanumeric key (served at /indexnow-key.txt)"
                onChange={(e) => setIndexNowKey(e.target.value)}
              />
              <Button size="sm" variant="secondary" type="button" onClick={handleGenerateIndexNowKey}>
                Generate Key
              </Button>
              <Button
                size="sm"
                variant="primary"
                type="button"
                onClick={handleSubmitIndexNow}
                loading={submittingIndexNow}
                disabled={!indexNowKey.trim()}
              >
                <Send className="h-3.5 w-3.5" /> Submit Public URLs
              </Button>
            </div>
            <span className="block text-[11px] text-muted">
              Click <strong>Generate Key</strong> and Save Changes — served automatically at <code>/indexnow-key.txt</code>.
            </span>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Consent Mode &amp; Privacy Safeguards</p>
          <div className="mt-3 space-y-3">
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-accent"
                checked={cookieConsentRequired}
                onChange={(e) => setCookieConsentRequired(e.target.checked)}
              />
              <div>
                <span className="font-medium text-foreground">Require Cookie Consent Banner</span>
                <p className="text-xs text-muted">
                  Displays a floating consent banner allowing visitors to accept or decline optional analytics.
                </p>
              </div>
            </label>

            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-accent"
                checked={ga4RespectConsent}
                onChange={(e) => setGa4RespectConsent(e.target.checked)}
              />
              <div>
                <span className="font-medium text-foreground">Enforce Google Consent Mode v2</span>
                <p className="text-xs text-muted">
                  Sets analytics_storage and ad_storage to denied until visitor explicitly accepts.
                </p>
              </div>
            </label>
          </div>
        </div>
      </Card>
    </div>
  );
}

function StatusPill({ label, connected, sub }: { label: string; connected: boolean; sub: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted">{label}</span>
        <span
          className={`h-2 w-2 rounded-full ${connected ? "bg-success" : "bg-border"}`}
        />
      </div>
      <p className="mt-1 truncate text-xs font-semibold text-foreground">{sub}</p>
    </div>
  );
}

function MetricCard({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="rounded-[22px] border border-border bg-surface p-5">
      <p className="text-xs font-medium uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-foreground">{value.toLocaleString()}</p>
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}
