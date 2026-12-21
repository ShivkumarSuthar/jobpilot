import type { ContactTopic, PlatformSettings, TeamMember } from "@/lib/types";

export const DEFAULT_TOPICS: ContactTopic[] = [
  { id: "account", label: "Account or login" },
  { id: "coins", label: "Sparks and payments" },
  { id: "refund", label: "Refund" },
  { id: "extension", label: "Chrome extension" },
  { id: "privacy", label: "Privacy or my data" },
  { id: "careers", label: "Careers / role application" },
  { id: "other", label: "Something else" },
];

export const DEFAULT_HOURS = "Mon-Sat, 10 AM - 7 PM IST";
export const DEFAULT_RESPONSE_TIME = "We answer within 2 working days.";
export const DEFAULT_INTRO =
  "Questions about your account, sparks and payments, refunds, the Chrome extension, privacy or deleting your data: write to us. We read every message.";
export const DEFAULT_FORM_TITLE = "Send us a message";

export const INPUT_CLS =
  "focus-ring h-9 w-full rounded-[9px] border border-border bg-surface px-3 text-[13px] text-foreground placeholder:text-muted/70 transition-colors focus:border-accent";

export const TEXTAREA_CLS =
  "focus-ring w-full rounded-[9px] border border-border bg-surface px-3 py-2 text-[13px] leading-relaxed text-foreground placeholder:text-muted/70 transition-colors focus:border-accent";

export function slugifyTopicId(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function normalizeSettings(s: PlatformSettings): PlatformSettings {
  return {
    ...s,
    contact_hours: s.contact_hours || DEFAULT_HOURS,
    contact_response_time: s.contact_response_time || DEFAULT_RESPONSE_TIME,
    contact_intro: s.contact_intro || DEFAULT_INTRO,
    contact_form_enabled: s.contact_form_enabled ?? true,
    contact_form_title: s.contact_form_title || DEFAULT_FORM_TITLE,
    contact_topics: s.contact_topics && s.contact_topics.length > 0 ? s.contact_topics : DEFAULT_TOPICS,
    team_members: Array.isArray(s.team_members) ? s.team_members : [],
  };
}

export function pickContactEditable(s: PlatformSettings) {
  return {
    operator_name: (s.operator_name || "").trim(),
    contact_email: (s.contact_email || "").trim(),
    operator_phone: (s.operator_phone || "").trim(),
    operator_address: (s.operator_address || "").trim(),
    support_reply_to: (s.support_reply_to || "").trim(),
    contact_whatsapp: (s.contact_whatsapp || "").trim(),
    contact_hours: (s.contact_hours || "").trim(),
    contact_response_time: (s.contact_response_time || "").trim(),
    contact_intro: (s.contact_intro || "").trim(),
    contact_form_enabled: s.contact_form_enabled ?? true,
    contact_form_title: (s.contact_form_title || DEFAULT_FORM_TITLE).trim(),
    contact_topics: (s.contact_topics || []).map((t) => ({ id: t.id, label: t.label.trim() })),
  };
}

export function diffContactFieldCount(a: PlatformSettings, b: PlatformSettings): string[] {
  const pa = pickContactEditable(a);
  const pb = pickContactEditable(b);
  const labels: Record<string, string> = {
    operator_name: "operator name",
    contact_email: "public email",
    operator_phone: "phone",
    operator_address: "address",
    support_reply_to: "form inbox",
    contact_whatsapp: "WhatsApp",
    contact_hours: "hours",
    contact_response_time: "SLA note",
    contact_intro: "intro copy",
    contact_form_enabled: "form toggle",
    contact_form_title: "form heading",
    contact_topics: "topics",
  };
  const changed: string[] = [];
  (Object.keys(pa) as (keyof typeof pa)[]).forEach((k) => {
    if (JSON.stringify(pa[k]) !== JSON.stringify(pb[k])) {
      changed.push(labels[k] || k);
    }
  });
  return changed;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "Yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function formatDurationCompact(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (hrs < 24) return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHr = hrs % 24;
  return remHr > 0 ? `${days}d ${remHr}h` : `${days}d`;
}

export function isFounderRole(role: string): boolean {
  return /\b(founder|co-?founder|ceo)\b/i.test(role || "");
}

export function cleanTeamMembers(team: TeamMember[]): TeamMember[] {
  return team
    .map((m, i) => ({
      id: slugifyTopicId(m.id || m.name) || `member-${i + 1}`,
      name: m.name.trim(),
      role: m.role.trim(),
      bio: (m.bio || "").trim(),
      linkedin_url: (m.linkedin_url || "").trim(),
      x_url: (m.x_url || "").trim(),
      email: (m.email || "").trim(),
    }))
    .filter((m) => m.name || m.role);
}
