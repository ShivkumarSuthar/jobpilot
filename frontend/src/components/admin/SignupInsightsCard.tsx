"use client";

import { MapPin } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import type { SignupInsights } from "@/lib/types";
import { Card, ErrorBox } from "../ui";

const RANGES = [7, 30, 90];
const SOURCE_NAMES: Record<string, string> = {
  direct: "Direct (typed / bookmark)",
  google: "Google",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X (Twitter)",
  youtube: "YouTube",
  telegram: "Telegram",
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  gemini: "Gemini",
  claude: "Claude",
  "(unknown)": "Not recorded",
};
const COUNTRY = (code: string) => {
  if (code === "(unknown)") return "Unknown";
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/* One ranked list: a thin bar per row (one hue, length = share of the top row), the name and count in text ink. */
function Ranked({ title, rows, name = (k) => k }: { title: string; rows: { key: string; n: number }[]; name?: (k: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-muted">Nothing yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.key}
              className="group rounded-md px-1 py-0.5 hover:bg-surface-2"
              title={`${name(r.key)}: ${r.n} sign-up${r.n === 1 ? "" : "s"} (${Math.round((100 * r.n) / Math.max(1, total))}% of this list)`}
            >
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate">{name(r.key)}</span>
                <span className="tabular-nums">{r.n}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-2" aria-hidden>
                <div className="h-full rounded-full bg-[var(--green)]" style={{ width: `${(100 * r.n) / max}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Where sign-ups are (state / city / country, from the IP: agent/geo.py) and how they found us (first visit's
   source, medium, campaign, landing page). Admin -> Overview. */
export function SignupInsightsCard() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<SignupInsights | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    return api.admin.signupInsights(days).then((res) => {
      setD(res);
      setError(null);
    }).catch((e) => setError(e instanceof Error ? e.message : "Failed to load signup insights"));
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <MapPin className="h-4 w-4" aria-hidden /> Where sign-ups come from
        </h2>
        <div className="flex gap-1" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${days === r ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>
      <ErrorBox message={error} />
      {d && (
        <>
          <p className="mt-2 text-sm">
            <strong className="text-2xl tabular-nums">{d.total}</strong>{" "}
            <span className="text-muted">
              sign-ups in the last {d.days} days · {d.located} with a known location
            </span>
          </p>
          {!d.geo_ready && (
            <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-xs">
              The location file isn&apos;t on the server yet (it downloads by itself at startup). New sign-ups get a
              location once it is there.
            </p>
          )}
          <div className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <Ranked title="State (India)" rows={d.by_state} name={(k) => (k === "(unknown)" ? "Unknown" : k)} />
            <Ranked title="City" rows={d.by_city} name={(k) => (k === "(unknown)" ? "Unknown" : k)} />
            <Ranked title="Country" rows={d.by_country} name={COUNTRY} />
            <Ranked title="Source" rows={d.by_source} name={(k) => SOURCE_NAMES[k] ?? k} />
            <Ranked title="Medium" rows={d.by_medium} />
            <Ranked title="Campaign (utm_campaign)" rows={d.by_campaign} />
          </div>
          {d.by_landing.length > 0 && (
            <div className="mt-6">
              <Ranked title="First page they saw" rows={d.by_landing} />
            </div>
          )}
          <p className="mt-4 text-xs text-muted">
            City is a guess on mobile data (it often shows the network&apos;s hub city); state and country are reliable.
            Source is recorded only when the visitor allowed analytics. {d.attribution}.
          </p>
        </>
      )}
    </Card>
  );
}
