/* What lets Auto apply go from job to job by itself: which jobs a round takes, whether the open page is really this
   job's, and what is on it. Only plain links to a form are followed; buttons, Next and Submit are the user's. */
import { isLinkedIn } from "./lib.js";

export const ROUND = 5;       // jobs got ready ahead
export const MAX_TRIES = 12;  // jobs looked at to find them
const HANDS_OFF = /(^|\.)(linkedin|naukri|indeed|glassdoor|foundit)\.(com|in|co\.in)$/i; // we don't click around on these

/* Good jobs of the user's own roles, in the order of the list; LinkedIn last, its forms can't be filled there. */
export function pickRound(jobs, roles, seen) {
  const ok = jobs.filter((j) => ["ready", "small"].includes(j.group) && !j.ghost && !j.low && j.url && !seen(j) && j.roles.some((r) => roles.includes(r)));
  return [...ok.filter((j) => !isLinkedIn(j.url)), ...ok.filter((j) => isLinkedIn(j.url))];
}

/* Boards whose form has an address of its own: opened straight away instead of the job post. */
export function formUrl(url) {
  try {
    const u = new URL(url);
    const p = u.pathname.replace(/\/$/, "");
    if (u.hostname === "jobs.lever.co" && /^\/[^/]+\/[\w-]{30,}$/.test(p)) u.pathname = `${p}/apply`;
    else if (u.hostname === "jobs.ashbyhq.com" && /^\/[^/]+\/[\w-]{30,}$/.test(p)) u.pathname = `${p}/application`;
    else if (u.hostname === "apply.workable.com" && /^\/[^/]+\/j\/\w+$/.test(p)) u.pathname = `${p}/apply/`;
    else if (/\.recruitee\.com$/.test(u.hostname) && /^\/o\/[^/]+$/.test(p)) u.pathname = `${p}/c/new`;
    return u.toString();
  } catch { return url; }
}

const words = (s) => (s || "").toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}+#]+/gu) || [];
const FILLER = new Set(["the", "and", "for", "with", "job", "pvt", "ltd", "private", "limited", "inc", "llc", "llp", "corp", "company", "india", "group"]);

/* Is this page about this job? A tab can move on to another post, and one company's resume must never go into
   another company's form. */
export function sameJob(job, page, url) {
  const heads = new Set(words(page?.heads));
  const want = [...new Set(words(job.title).filter((w) => w.length > 1 && !FILLER.has(w)))];
  const title = want.length ? want.filter((w) => heads.has(w)).length / want.length : 0;
  if (title >= 0.6) return true;
  const co = words(job.company).filter((w) => !FILLER.has(w));
  const glued = words(`${page?.heads || ""} ${url}`).join("");
  const named = !!co.length && (glued.includes(co.slice(0, 2).join("")) || (co[0].length > 3 && glued.includes(co[0])));
  return named && title >= 0.3;
}

export const mayFollow = (url) => { try { return !HANDS_OFF.test(new URL(url).hostname); } catch { return false; } };

/* Runs inside the page, so it must stand on its own. Reads only; the one link it returns is a plain "Apply" link. */
export function pageState() {
  const seen = (el) => !!el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const tidy = (t) => (t || "").replace(/\s+/g, " ").trim();
  const heads = [document.title, document.querySelector('meta[property="og:title"]')?.content, ...[...document.querySelectorAll("h1, h2")].slice(0, 8).map((n) => n.textContent)].map(tidy).join(" | ").slice(0, 1500);
  const body = tidy(document.body?.innerText).slice(0, 3000);
  const APPLY = /^(easy )?(apply|apply now|apply here|apply online|apply (for|to) (this |the )?(job|role|position|opening)( now)?|apply on (the )?(company|employer)('s|’s)? (web)?site|i('|’)?m interested|start (your )?application)$/i;
  const links = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    if (!/^https?:$/.test(a.protocol) || !seen(a)) continue;
    if (!APPLY.test(tidy(a.innerText || a.getAttribute("aria-label")).replace(/[^\p{L}\p{N}'’ ]/gu, "").trim())) continue;
    const to = a.href.split("#")[0];
    if (to !== location.href.split("#")[0]) links.add(a.href);
  }
  return {
    heads,
    password: [...document.querySelectorAll('input[type="password"]')].some(seen),
    closed: /no longer (accepting|available|open|active)|(position|job|role|posting|vacancy) (has been |is |was |has )?(filled|closed|expired|removed)|page (not found|can('|’)?t be found|doesn('|’)?t exist)|\b404\b/i.test(`${heads} ${body.length < 1500 ? body : ""}`)
      || /no longer accepting applications|this (job|position|posting) (is no longer|has (expired|closed|been (filled|closed)))/i.test(body),
    link: links.size === 1 ? [...links][0] : null, // several = a list of jobs: we can't know which is ours
  };
}
