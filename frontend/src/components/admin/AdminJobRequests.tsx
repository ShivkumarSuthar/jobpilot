"use client";

import { LinkedText } from "@/components/Url";
import { Check, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { swalPrompt, useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { AdminRefreshButton, useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { AdminJobRequest } from "@/lib/types";

type Status = AdminJobRequest["status"];
const TABS: { id: Status; label: string }[] = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

/**
 * Jobs users added by hand. Until approved only the user who added it sees it; approving posts it to every user
 * whose search fits (a curated post), rejecting keeps it private with the reason shown on the user's copy.
 */
export function AdminJobRequests() {
  const [status, setStatus] = useState<Status>("pending");
  const [items, setItems] = useState<AdminJobRequest[] | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [counts, setCounts] = useState<Record<Status, number>>({ pending: 0, approved: 0, rejected: 0 });
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    return api.admin
      .jobRequests(status)
      .then((r) => {
        setItems(r.items);
        setCounts(r.counts);
        setLastRefreshedAt(new Date());
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load requests"));
  }, [status]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);
  useAdminRefresh(load);

  async function approve(r: AdminJobRequest) {
    try {
      const res = await api.admin.reviewJobRequest(r.id, { approve: true });
      toast(
        res.delivered
          ? `Approved: added to ${res.delivered} ${res.delivered === 1 ? "user's" : "users'"} lists`
          : "Approved: it will reach users whose search fits on their next search",
      );
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not approve", "error");
    }
  }

  async function reject(r: AdminJobRequest) {
    const reason = await swalPrompt({
      title: "Reject this job?",
      text: "It stays in the user's own list. The reason is shown to them (optional).",
      placeholder: "e.g. The posting is closed / not a real opening",
      confirmText: "Reject",
    });
    if (reason === null) return;
    try {
      await api.admin.reviewJobRequest(r.id, { approve: false, reason });
      toast("Rejected: it stays private to the user");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not reject", "error");
    }
  }

  return (
    <div className="rounded-[22px] bg-[var(--surface)] p-5 shadow-[0_0_0_1px_var(--line)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--ink)]">Jobs users added</h2>
          <p className="mt-0.5 text-[13px] text-[var(--grey)]">
            Only the user who added a job sees it until you approve it. Approved jobs go to everyone whose search fits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[12px] bg-[var(--surface-2)] p-[3px] dark:bg-[var(--surface-2)]" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={status === t.id}
                onClick={() => setStatus(t.id)}
                className={`focus-ring rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition ${
                  status === t.id ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm" : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {t.label} <span className="tabular-nums opacity-70">{counts[t.id]}</span>
              </button>
            ))}
          </div>
          <AdminRefreshButton
            onRefresh={load}
            lastRefreshedAt={lastRefreshedAt}
            variant="ghost"
            ariaLabel="Refresh job requests"
          />
        </div>
      </div>

      {error && <div className="mt-4"><ErrorBox message={error} /></div>}

      <div className="mt-4 divide-y divide-[var(--line)] border-t border-[var(--line)]">
        {items === null && !error &&
          [0, 1, 2].map((k) => (
            <div key={k} className="space-y-2 py-4">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        {items?.length === 0 && (
          <p className="py-8 text-center text-[14px] text-[var(--grey)]">
            {status === "pending" ? "Nothing waiting. New jobs users add show up here." : `No ${status} jobs yet.`}
          </p>
        )}
        {items?.map((r) => (
          <div key={r.id} className="py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-[15px] text-[var(--ink)]">{r.title}</b>
                  {r.same_pending > 0 && (
                    <span className="rounded-full bg-warning-soft px-2 py-[2px] text-[11.5px] font-bold text-warning">
                      +{r.same_pending} more {r.same_pending === 1 ? "request" : "requests"} for this job
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] text-[var(--grey)]">
                  {[r.company, r.location, r.posted && `posted ${r.posted}`].filter(Boolean).join(" · ")}
                </p>
                <p className="mt-1 text-[12.5px] text-[var(--grey)]">
                  Added by <b className="font-semibold text-[var(--ink)]">{r.user_name || r.user_email}</b>
                  {r.user_name ? ` (${r.user_email})` : ""} ·{" "}
                  {new Date(r.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  {r.status === "rejected" && r.reason ? ` · Reason: ${r.reason}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {r.url && (
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[var(--ink)] shadow-[inset_0_0_0_1.5px_var(--line)] hover:bg-[var(--mint)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open post
                  </a>
                )}
                {r.status === "pending" && (
                  <>
                    <Button variant="secondary" size="sm" onClick={() => reject(r)}>
                      <X className="h-3.5 w-3.5" /> Reject
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => approve(r)}>
                      <Check className="h-3.5 w-3.5" /> Approve
                    </Button>
                  </>
                )}
              </div>
            </div>
            {r.description && (
              <div className="mt-2">
                <p
                  className={`text-[13px] leading-relaxed whitespace-pre-line text-body ${
                    open === r.id ? "" : "line-clamp-3"
                  }`}
                >
                  <LinkedText text={r.description} />
                </p>
                {r.description.length > 260 && (
                  <button
                    type="button"
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                    className="mt-1 text-[12.5px] font-semibold text-[var(--ink)] hover:underline"
                  >
                    {open === r.id ? "Show less" : "Read full description"}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
