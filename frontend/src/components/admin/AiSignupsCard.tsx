import { Bot } from "lucide-react";
import type { AiSignupStats } from "@/lib/types";
import { Card } from "../ui";

const NAMES: Record<string, string> = {
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  claude: "Claude",
  gemini: "Gemini",
  copilot: "Copilot",
  deepseek: "DeepSeek",
  grok: "Grok",
  meta_ai: "Meta AI",
  you: "You.com",
  phind: "Phind",
  andi: "Andi",
};

/* Sign-ups that came from an AI answer (agent/admin_api.ai_signup_stats): which assistants send people and which
   pages they recommend. Counted only when the visitor allowed analytics and signed up within two days. */
export function AiSignupsCard({ stats }: { stats: AiSignupStats }) {
  const pct = stats.all_signups ? Math.round((100 * stats.total) / stats.all_signups) : 0;
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Bot className="h-4 w-4" aria-hidden /> Sign-ups from AI answers
        </h2>
        <span className="text-xs text-muted">Last {stats.days} days</span>
      </div>
      <p className="mt-2 text-sm">
        <strong className="text-2xl tabular-nums">{stats.total}</strong>{" "}
        <span className="text-muted">
          of {stats.all_signups} sign-ups ({pct}%) came from ChatGPT, Perplexity and other AI assistants
        </span>
      </p>
      {stats.total > 0 ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">By assistant</p>
            <ul className="mt-2 space-y-1 text-sm">
              {stats.by_source.map((s) => (
                <li key={s.source} className="flex justify-between gap-3">
                  <span>{NAMES[s.source] ?? s.source}</span>
                  <span className="tabular-nums">{s.n}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Landing page</p>
            <ul className="mt-2 space-y-1 text-sm">
              {stats.by_landing.map((l) => (
                <li key={l.path} className="flex justify-between gap-3">
                  <span className="truncate font-mono text-xs">{l.path}</span>
                  <span className="tabular-nums">{l.n}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">
          None yet. Counted when a visitor arrives from an AI assistant (and allowed analytics), then signs up.
        </p>
      )}
    </Card>
  );
}
