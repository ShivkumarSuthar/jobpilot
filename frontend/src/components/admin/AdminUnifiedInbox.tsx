"use client";

import { Briefcase, Check, ChevronDown, ExternalLink, Flag, Inbox, Mail, Send, Star, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/Toast";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { dispatchAdminRefresh } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { AdminFeedback, AdminJobRequest, ContactMessage, JobReportRow } from "@/lib/types";

export type InboxFilter = "all" | "enquiries" | "jobs" | "scam" | "reviews";

type QueueEntry =
  | { kind: "enquiries"; id: string; sortAt: string; badge: string; title: string; subtitle: string; data: ContactMessage }
  | { kind: "jobs"; id: string; sortAt: string; badge: string; title: string; subtitle: string; data: AdminJobRequest }
  | { kind: "scam"; id: string; sortAt: string; badge: string; title: string; subtitle: string; data: JobReportRow }
  | { kind: "reviews"; id: string; sortAt: string; badge: string; title: string; subtitle: string; data: AdminFeedback };

function shortTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function AdminUnifiedInbox({
  filter,
  onFilterChange,
}: {
  filter: InboxFilter;
  onFilterChange: (next: InboxFilter) => void;
}) {
  const toast = useToast();
  const [boxMode, setBoxMode] = useState<"pending" | "history">("pending");
  const [enquiries, setEnquiries] = useState<ContactMessage[]>([]);
  const [historyEnquiries, setHistoryEnquiries] = useState<ContactMessage[]>([]);
  const [jobReqs, setJobReqs] = useState<AdminJobRequest[]>([]);
  const [historyJobs, setHistoryJobs] = useState<AdminJobRequest[]>([]);
  const [reports, setReports] = useState<JobReportRow[]>([]);
  const [reviews, setReviews] = useState<AdminFeedback[]>([]);
  const [historyReviews, setHistoryReviews] = useState<AdminFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const load = useCallback(async () => {
    try {
      const [enq, req, appReq, rejReq, rep, fb] = await Promise.allSettled([
        api.admin.contactMessages(""),
        api.admin.jobRequests("pending"),
        api.admin.jobRequests("approved"),
        api.admin.jobRequests("rejected"),
        api.admin.reports(),
        api.admin.feedback(),
      ]);
      if (enq.status === "fulfilled") {
        setEnquiries(enq.value.items.filter((m) => m.status === "new"));
        setHistoryEnquiries(enq.value.items.filter((m) => m.status !== "new"));
      }
      if (req.status === "fulfilled") setJobReqs(req.value.items);
      const pastJobs: AdminJobRequest[] = [];
      if (appReq.status === "fulfilled") pastJobs.push(...appReq.value.items);
      if (rejReq.status === "fulfilled") pastJobs.push(...rejReq.value.items);
      setHistoryJobs(pastJobs);
      if (rep.status === "fulfilled") setReports(rep.value);
      if (fb.status === "fulfilled") {
        setReviews(fb.value.items.filter((r) => r.status === "new"));
        setHistoryReviews(fb.value.items.filter((r) => r.status !== "new"));
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load inbox");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useAdminRefresh(load);

  const srcEnquiries = boxMode === "pending" ? enquiries : historyEnquiries;
  const srcJobs = boxMode === "pending" ? jobReqs : historyJobs;
  const srcReports = useMemo(() => (boxMode === "pending" ? reports : []), [boxMode, reports]);
  const srcReviews = boxMode === "pending" ? reviews : historyReviews;

  const allItems = useMemo<QueueEntry[]>(() => {
    const out: QueueEntry[] = [];
    for (const m of srcEnquiries) {
      out.push({
        kind: "enquiries",
        id: `enq-${m.id}`,
        sortAt: m.created_at,
        badge: boxMode === "pending" ? "ENQUIRY" : `ENQUIRY · ${m.status.toUpperCase()}`,
        title: m.topic_label || m.message.slice(0, 60) || "Contact enquiry",
        subtitle: `${m.name || m.email}${m.topic_label ? ` · ${m.topic_label}` : ""}`,
        data: m,
      });
    }
    for (const r of srcJobs) {
      out.push({
        kind: "jobs",
        id: `job-${r.id}`,
        sortAt: r.reviewed_at || r.created_at,
        badge: boxMode === "pending" ? "JOB REQUEST" : `JOB · ${r.status.toUpperCase()}`,
        title: `${r.title} — ${r.company}`,
        subtitle: `${r.user_email}${r.location ? ` · ${r.location}` : ""}`,
        data: r,
      });
    }
    for (const p of srcReports) {
      const total = (p.scam || 0) + (p.not_hiring || 0) + (p.closed || 0);
      out.push({
        kind: "scam",
        id: `rep-${p.job_key}`,
        sortAt: p.last_at || "",
        badge: "SCAM REPORT",
        title: p.title || p.job_key,
        subtitle: `${p.company || "Unknown company"} · ${total} report${total === 1 ? "" : "s"}`,
        data: p,
      });
    }
    for (const f of srcReviews) {
      out.push({
        kind: "reviews",
        id: `rev-${f.id}`,
        sortAt: f.reviewed_at || f.created_at,
        badge: boxMode === "pending" ? `REVIEW · ${f.rating}★` : `REVIEW · ${f.status.toUpperCase()}`,
        title: f.body ? `"${f.body.slice(0, 68)}${f.body.length > 68 ? "…" : ""}"` : `${f.rating}-star rating`,
        subtitle: f.email || "User feedback",
        data: f,
      });
    }
    return out.sort((a, b) => (b.sortAt || "").localeCompare(a.sortAt || ""));
  }, [boxMode, srcEnquiries, srcJobs, srcReports, srcReviews]);

  const visible = useMemo(
    () => (filter === "all" ? allItems : allItems.filter((i) => i.kind === filter)),
    [allItems, filter],
  );

  const active = useMemo(
    () => visible.find((i) => i.id === selectedId) ?? visible[0] ?? null,
    [visible, selectedId],
  );

  useEffect(() => {
    if (active?.kind === "enquiries") setNoteDraft(active.data.admin_note || "");
    setRejectReason("");
  }, [active]);

  const chipCounts = {
    all: allItems.length,
    enquiries: srcEnquiries.length,
    jobs: srcJobs.length,
    scam: srcReports.length,
    reviews: srcReviews.length,
  };

  async function refreshAll() {
    await load();
    void dispatchAdminRefresh();
  }

  async function actEnquiry(msg: ContactMessage, status: "replied" | "archived") {
    setBusy(true);
    try {
      await api.admin.updateContactMessage(msg.id, { status, admin_note: noteDraft });
      toast(status === "replied" ? "Marked as replied" : "Enquiry archived");
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function deleteEnquiry(msg: ContactMessage) {
    setBusy(true);
    try {
      await api.admin.deleteContactMessage(msg.id);
      toast("Enquiry deleted");
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  async function reviewJob(req: AdminJobRequest, approve: boolean) {
    setBusy(true);
    try {
      await api.admin.reviewJobRequest(req.id, { approve, reason: approve ? "" : rejectReason, audience: "match" });
      toast(approve ? "Job approved & delivered" : "Job request rejected");
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update job request");
    } finally {
      setBusy(false);
    }
  }

  async function setReviewStatus(fb: AdminFeedback, status: "approved" | "hidden") {
    setBusy(true);
    try {
      await api.admin.setFeedback(fb.id, status);
      toast(status === "approved" ? "Review approved for site" : "Review hidden");
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update review");
    } finally {
      setBusy(false);
    }
  }

  const badgeClass = (kind: QueueEntry["kind"]) => {
    if (kind === "enquiries") return "bg-warning-soft text-warning";
    if (kind === "jobs") return "bg-[var(--accent-soft)] text-[var(--gdark)]";
    if (kind === "scam") return "bg-danger-soft text-danger";
    return "bg-[var(--surface-2)] text-[var(--grey)]";
  };

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Skeleton className="h-[520px] !rounded-2xl" />
        <Skeleton className="h-[520px] !rounded-2xl" />
      </div>
    );
  }

  const pendingTotal = enquiries.length + jobReqs.length + reports.length + reviews.length;
  const historyTotal = historyEnquiries.length + historyJobs.length + historyReviews.length;

  const filterOptions = [
    { id: "all" as const, short: "All", label: "All queues", icon: Inbox },
    { id: "enquiries" as const, short: "Enquiries", label: "Enquiries", icon: Mail },
    { id: "jobs" as const, short: "Jobs", label: "Jobs", icon: Briefcase },
    { id: "scam" as const, short: "Scam", label: "Scam reports", icon: Flag },
    { id: "reviews" as const, short: "Reviews", label: "Reviews", icon: Star },
  ];
  const activeFilterOpt = filterOptions.find((o) => o.id === filter) ?? filterOptions[0];
  const activeFilterCount = chipCounts[activeFilterOpt.id];

  return (
    <div className="space-y-3">
      <ErrorBox message={error} />
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Left queue list */}
        <aside className="flex max-h-[calc(100dvh-180px)] flex-col rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
          {/* Option A: single clean row — underline tabs + queue filter dropdown */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)]">
            <div className="flex items-center gap-4" role="tablist" aria-label="Inbox view">
              <button
                type="button"
                role="tab"
                aria-selected={boxMode === "pending"}
                onClick={() => setBoxMode("pending")}
                className={`focus-ring relative inline-flex items-center gap-1.5 pt-1 pb-2.5 text-[13px] transition ${
                  boxMode === "pending" ? "font-bold text-[var(--ink)]" : "font-semibold text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                <span>Pending</span>
                {pendingTotal > 0 && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[var(--gdark)] tabular-nums">
                    {pendingTotal}
                  </span>
                )}
                {boxMode === "pending" && (
                  <span className="absolute right-0 -bottom-px left-0 h-[2px] rounded-full bg-[var(--green)]" aria-hidden />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={boxMode === "history"}
                onClick={() => setBoxMode("history")}
                className={`focus-ring relative inline-flex items-center gap-1.5 pt-1 pb-2.5 text-[13px] transition ${
                  boxMode === "history" ? "font-bold text-[var(--ink)]" : "font-semibold text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                <span>History</span>
                {historyTotal > 0 && (
                  <span className="rounded-full bg-[var(--off)] px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[var(--grey)] tabular-nums">
                    {historyTotal}
                  </span>
                )}
                {boxMode === "history" && (
                  <span className="absolute right-0 -bottom-px left-0 h-[2px] rounded-full bg-[var(--green)]" aria-hidden />
                )}
              </button>
            </div>

            <div className="relative mb-1.5" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={menuOpen}
                className={`focus-ring inline-flex h-[30px] items-center gap-1.5 rounded-[8px] border px-2.5 text-[12px] font-semibold transition ${
                  menuOpen || filter !== "all"
                    ? "border-[var(--green)] bg-[var(--surface)] text-[var(--ink)]"
                    : "border-[var(--line)] bg-[var(--off)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="tabular-nums">
                  {activeFilterOpt.short}
                  {filter !== "all" && activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                </span>
                <ChevronDown className={`h-3.5 w-3.5 text-[var(--grey)] transition-transform ${menuOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>

              {menuOpen && (
                <div
                  role="listbox"
                  aria-label="Filter queue"
                  className="absolute right-0 z-30 mt-1.5 w-[205px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1.5 shadow-[0_10px_26px_rgba(0,0,0,0.14)]"
                >
                  {filterOptions.map((opt) => {
                    const Icon = opt.icon;
                    const count = chipCounts[opt.id];
                    const selected = filter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onFilterChange(opt.id);
                          setMenuOpen(false);
                        }}
                        className={`focus-ring flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition ${
                          selected
                            ? "bg-[var(--off)] font-bold text-[var(--ink)]"
                            : "font-medium text-[var(--ink)] hover:bg-[var(--off)]"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Icon
                            className={`h-3.5 w-3.5 ${selected ? "text-[var(--green)]" : "text-[var(--grey)]"}`}
                            aria-hidden
                          />
                          <span>{opt.label}</span>
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums ${
                            count > 0 ? "bg-[var(--accent-soft)] text-[var(--gdark)]" : "text-[var(--grey)]"
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2 overflow-y-auto pr-0.5">
            {visible.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <Inbox className="h-7 w-7 text-[var(--grey)] opacity-60" aria-hidden />
                <p className="mt-2 text-sm font-semibold text-[var(--ink)]">Inbox zero</p>
                <p className="mt-0.5 text-xs text-[var(--grey)]">Nothing pending in this queue right now.</p>
              </div>
            ) : (
              visible.map((item) => {
                const selected = active?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`focus-ring block w-full rounded-[12px] border p-3 text-left transition ${
                      selected
                        ? "border-[var(--green)] bg-[var(--surface)] shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
                        : "border-[var(--line)] bg-[var(--off)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${badgeClass(item.kind)}`}>
                        {item.badge}
                      </span>
                      <span className="text-[11px] text-[var(--grey)]">{shortTime(item.sortAt)}</span>
                    </div>
                    <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">{item.title}</div>
                    <div className="mt-0.5 truncate text-[12px] text-[var(--grey)]">{item.subtitle}</div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right detail & action pane */}
        <section className="flex min-h-[420px] flex-col rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
          {!active ? (
            <div className="m-auto text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">All caught up</p>
              <p className="mt-1 text-xs text-[var(--grey)]">Select an item on the left when new items arrive.</p>
            </div>
          ) : active.kind === "enquiries" ? (
            <div className="flex flex-1 flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div>
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${badgeClass("enquiries")}`}>
                    ENQUIRY{active.data.topic_label ? ` · ${active.data.topic_label.toUpperCase()}` : ""}
                  </span>
                  <h2 className="mt-2 text-[19px] font-semibold text-[var(--ink)]">
                    {active.data.topic_label || "Contact enquiry"}
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--grey)]">
                    <strong className="text-[var(--ink)]">{active.data.name || "Visitor"}</strong> · {active.data.email} ·{" "}
                    {shortTime(active.data.created_at)}
                  </p>
                </div>
              </div>
              <div className="whitespace-pre-wrap rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-4 text-[14px] leading-relaxed text-[var(--text-body)]">
                {active.data.message}
              </div>
              <div>
                <label className="mb-1.5 block text-[11.5px] font-bold tracking-wide text-[var(--grey)] uppercase">
                  Internal note
                </label>
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Optional internal note for this enquiry..."
                  className="focus-ring min-h-[88px] w-full rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-3 text-sm"
                />
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => actEnquiry(active.data, "replied")}>
                    Mark replied
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => actEnquiry(active.data, "archived")}>
                    Archive
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => deleteEnquiry(active.data)}>
                    <Trash2 className="h-3.5 w-3.5 text-danger" /> Delete
                  </Button>
                </div>
                <a
                  href={`mailto:${encodeURIComponent(active.data.email)}?subject=${encodeURIComponent(`Re: ${active.data.topic_label || "Your ApplyAlter enquiry"}`)}`}
                  className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--green)] px-4 text-[13px] font-semibold text-white hover:opacity-95"
                >
                  <Send className="h-3.5 w-3.5" /> Reply via email
                </a>
              </div>
            </div>
          ) : active.kind === "jobs" ? (
            <div className="flex flex-1 flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div>
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${badgeClass("jobs")}`}>
                    JOB REQUEST
                  </span>
                  <h2 className="mt-2 text-[19px] font-semibold text-[var(--ink)]">
                    {active.data.title} — {active.data.company}
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--grey)]">
                    {active.data.location || "Location not specified"} · Submitted by {active.data.user_email} ·{" "}
                    {shortTime(active.data.created_at)}
                  </p>
                </div>
                {active.data.url && (
                  <a
                    href={active.data.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--off)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    Open job link <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <div className="max-h-[260px] overflow-y-auto whitespace-pre-wrap rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-4 text-[13.5px] leading-relaxed text-[var(--text-body)]">
                {active.data.description || "No description provided."}
              </div>
              <div>
                <label className="mb-1.5 block text-[11.5px] font-bold tracking-wide text-[var(--grey)] uppercase">
                  Reject reason (optional, shown to user)
                </label>
                <input
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. Expired posting or missing job description"
                  className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--off)] px-3 text-sm"
                />
              </div>
              <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-[var(--line)] pt-4">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => reviewJob(active.data, false)}>
                  <X className="h-3.5 w-3.5" /> Reject
                </Button>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => reviewJob(active.data, true)}>
                  <Check className="h-3.5 w-3.5" /> Approve &amp; deliver
                </Button>
              </div>
            </div>
          ) : active.kind === "scam" ? (
            <div className="flex flex-1 flex-col gap-4">
              <div className="border-b border-[var(--line)] pb-4">
                <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${badgeClass("scam")}`}>
                  SCAM REPORT
                </span>
                <h2 className="mt-2 text-[19px] font-semibold text-[var(--ink)]">{active.data.title || active.data.job_key}</h2>
                <p className="mt-1 text-[13px] text-[var(--grey)]">{active.data.company || "Unknown company"}</p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-3">
                  <div className="text-xs text-[var(--grey)]">Scam flags</div>
                  <div className="mt-1 text-2xl font-light text-danger tabular-nums">{active.data.scam}</div>
                </div>
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-3">
                  <div className="text-xs text-[var(--grey)]">Not hiring</div>
                  <div className="mt-1 text-2xl font-light text-[var(--ink)] tabular-nums">{active.data.not_hiring}</div>
                </div>
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-3">
                  <div className="text-xs text-[var(--grey)]">Closed</div>
                  <div className="mt-1 text-2xl font-light text-[var(--ink)] tabular-nums">{active.data.closed}</div>
                </div>
              </div>
              {active.data.url && (
                <a
                  href={active.data.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex w-fit items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--off)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)]"
                >
                  Inspect reported job link <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <p className="mt-auto text-xs text-[var(--grey)]">
                Job key: <code>{active.data.job_key}</code> · Last reported {shortTime(active.data.last_at)}
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-4">
              <div className="border-b border-[var(--line)] pb-4">
                <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${badgeClass("reviews")}`}>
                  USER REVIEW
                </span>
                <div className="mt-2 flex items-center gap-1 text-warning">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`h-4 w-4 ${i < active.data.rating ? "fill-current" : "opacity-25"}`}
                      aria-hidden
                    />
                  ))}
                  <span className="ml-2 text-sm font-semibold text-[var(--ink)]">{active.data.rating} / 5</span>
                </div>
                <p className="mt-1 text-[13px] text-[var(--grey)]">
                  {active.data.email || "User"} · {shortTime(active.data.created_at)}
                </p>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-4 text-[14.5px] leading-relaxed text-[var(--ink)]">
                {active.data.body || "No written comment provided."}
              </div>
              <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-[var(--line)] pt-4">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setReviewStatus(active.data, "hidden")}>
                  Hide
                </Button>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => setReviewStatus(active.data, "approved")}>
                  <Check className="h-3.5 w-3.5" /> Approve for website
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
