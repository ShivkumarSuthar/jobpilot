"use client";

import { Url, LinkedText } from "@/components/Url";
import { Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { AdminFeedback, AdminFeedbackList } from "@/lib/types";
import { useToast } from "../Toast";
import { Button, Card, ErrorBox, Skeleton } from "../ui";

type Filter = "all" | "public" | "low";

/* Every rating users sent, good or bad. Only ones the user allowed can be shown on the site, and only as written:
   approve shows it, hide takes it off. */
export function FeedbackCard() {
  const [data, setData] = useState<AdminFeedbackList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const toast = useToast();

  const load = useCallback(() => {
    return api.admin.feedback().then((res) => {
      setData(res);
      setError(null);
    }).catch((e) => (setError(e.message), setData({ items: [], count: 0, average: null, by_star: {} })));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  const items = useMemo(() => {
    const all = data?.items ?? [];
    if (filter === "public") return all.filter((f) => f.public_ok);
    if (filter === "low") return all.filter((f) => f.rating <= 3);
    return all;
  }, [data, filter]);

  async function setStatus(f: AdminFeedback, status: "approved" | "hidden") {
    try {
      await api.admin.setFeedback(f.id, status);
      setData((d) => (d ? { ...d, items: d.items.map((x) => (x.id === f.id ? { ...x, status } : x)) } : d));
      toast(status === "approved" ? "Shown on the site" : "Hidden from the site");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    }
  }

  if (!data) return <Skeleton className="h-24 !rounded-xl" />;

  return (
    <Card>
      <ErrorBox message={error} />
      <p className="text-sm">
        {data.count ? (
          <>
            <span className="font-semibold">{data.average?.toFixed(1)} / 5</span> from {data.count} rating
            {data.count === 1 ? "" : "s"} ·{" "}
            {[5, 4, 3, 2, 1].map((n) => `${n}★ ${data.by_star[String(n)] ?? 0}`).join(" · ")}
          </>
        ) : (
          <span className="text-muted">No feedback yet. Users are asked after an interview, an offer or 3 tailored resumes.</span>
        )}
      </p>
      {data.count > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {(
            [
              ["all", "All"],
              ["public", "Allowed on site"],
              ["low", "3★ and below"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`focus-ring rounded-lg px-2.5 py-1 text-xs font-medium ${filter === k ? "bg-surface-2 font-semibold" : "text-muted hover:bg-surface-2"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-3 divide-y divide-border">
        {items.map((f) => (
          <li key={f.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <span className="flex" aria-label={`${f.rating} of 5 stars`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} aria-hidden="true" className={`h-3.5 w-3.5 ${n <= f.rating ? "fill-[var(--warning)] text-[var(--warning)]" : ""}`} />
                ))}
              </span>
              <Url text={f.email} />
              <span>· {new Date(f.created_at).toLocaleDateString()}</span>
              {f.reason && <span>· asked after: {f.reason}</span>}
              <span>· {!f.public_ok ? "private" : f.status === "approved" ? "on the site" : f.status === "hidden" ? "hidden" : "allowed, not shown yet"}</span>
            </div>
            {f.body && <p className="mt-1 whitespace-pre-line"><LinkedText text={f.body} /></p>}
            {f.public_ok && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">
                  Signed: {f.display_name || "ApplyAlter user"}
                  {f.role_label ? `, ${f.role_label}` : ""}
                </span>
                {f.status !== "approved" ? (
                  <Button size="sm" variant="primary" onClick={() => setStatus(f, "approved")}>
                    Show on site
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => setStatus(f, "hidden")}>
                    Hide
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
