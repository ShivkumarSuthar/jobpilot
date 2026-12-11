import { Fragment, type ReactNode } from "react";

/**
 * A URL, email or path shown as text. On a narrow screen it may wrap, but only at natural points:
 * after "/" and before ".", "?", "&", "#", "@" (so "applyalter.in/talent/priya" never splits as "applya|lter").
 * If one piece is still wider than the line, .wrap-url lets it break as a last resort instead of
 * pushing the page sideways.
 */
export function Url({ text, className = "" }: { text: string | null | undefined; className?: string }) {
  if (!text) return null;
  // no regex lookbehind: older iPhone Safari can't parse it
  const parts: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (".?&#@".includes(ch) && cur) {
      parts.push(cur);
      cur = "";
    }
    cur += ch;
    if (ch === "/") {
      parts.push(cur);
      cur = "";
    }
  }
  if (cur) parts.push(cur);
  return (
    <span className={`wrap-url ${className}`}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p}
        </Fragment>
      ))}
    </span>
  );
}

const LINK_RE = /(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;
const TRAIL = /[.,;:!?)\]}]+$/;

/** "https://www.careers.acme.com/jobs/123?utm=x" → "careers.acme.com/jobs/123", cut to about 42 characters. */
export function shortUrl(href: string, max = 42): string {
  const bare = href.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return bare.length > max ? `${bare.slice(0, max - 1)}…` : bare;
}

/**
 * Plain text (a job description, an AI note) with its web addresses and emails turned into links.
 * A link shows a short, readable form (careers.acme.com/jobs/12…) and opens the full address, so a
 * 200-character tracking URL no longer fills five broken lines on a phone.
 */
export function LinkedText({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    let raw = m[0];
    const trail = raw.match(TRAIL)?.[0] ?? "";
    raw = raw.slice(0, raw.length - trail.length);
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const isEmail = !/^(https?:\/\/|www\.)/i.test(raw) && raw.includes("@");
    const href = isEmail ? `mailto:${raw}` : /^www\./i.test(raw) ? `https://${raw}` : raw;
    out.push(
      <a
        key={at}
        href={href}
        title={raw}
        {...(isEmail ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" })}
        className="font-medium text-[var(--accent)] underline decoration-1 underline-offset-2 hover:decoration-2"
      >
        <Url text={isEmail ? raw : shortUrl(raw)} />
      </a>,
    );
    if (trail) out.push(trail);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
