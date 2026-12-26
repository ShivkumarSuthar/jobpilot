/* Fills the application form on the open page and keeps track of where each answer came from. The filling itself is
   panel.js's applyForm: it never presses Next or Submit and skips personal questions. */
import { app, cant, inTab } from "./lib.js";

const AI_BATCH = 8; // the server's limit per call
const clean = (q) => q.replace(/\s*[*✱]\s*$/, "").trim();
/* "Why do you want to join us?", "Have you worked here before?": right for one company, wrong in the next one's form.
   The server only notices this when the company's name is written out, so these are neither saved nor filled from memory. */
const ONE_COMPANY = [
  /\b(why|what (excites|interests|attracts|motivates|draws|makes|do you know)|interest(ed)? in|passionate about)\b.*\b(us|we|our|here|(this|the) (role|job|position|company|organi[sz]ation|team|opportunity|opening))\b/i,
  /\b(worked|employed|applied|interviewed|relatives?|friends?|family|know anyone)\b.*\b(us|our|here|this (company|organi[sz]ation))\b/i,
];
export const onlyThisCompany = (question) => ONE_COMPANY.some((r) => r.test(question));
export const isOpenQuestion = (q) => q.kind === "text" || q.kind === "textarea";

export async function startForm(item, tab, coverLetter) {
  const r = await app(`/jobs/${item.job_id}/apply/fill`, "POST", { resume: "tailored", page_url: tab.url, cover_letter: coverLetter });
  return {
    itemId: item.id, jobId: item.job_id, appId: r.application_id, tabId: tab.id, url: tab.url, resume: r.resume.file_name, missingProfile: r.missing || [],
    payload: {
      profile: r.profile, file: { name: r.resume.file_name, b64: r.resume.pdf_base64 }, history: r.history || null, appId: r.application_id, jobId: item.job_id,
      coverLetter: r.cover_letter ? { name: r.cover_letter.file_name, b64: r.cover_letter.pdf_base64, text: r.cover_letter.text } : null,
    },
    filled: [], answers: {}, questions: [], forYou: [], missing: [], attached: false, coverAttached: false, personal: 0, userAnswers: [],
  };
}

async function put(f, answers, source) {
  const byFrame = Map.groupBy(answers, (a) => a.key.split("|")[0]);
  const done = new Set();
  for (const [frame, list] of byFrame) {
    const res = await inTab(f.tabId, applyForm, ["answer", { answers: list.map((a) => ({ ref: a.key.split("|")[1], answer: a.answer, source: source === "ai" ? "ai" : "memory" })) }], Number(frame));
    for (const ref of res?.[0]?.result?.filled || []) done.add(`${frame}|${ref}`);
  }
  for (const a of answers) if (done.has(a.key)) f.answers[clean(a.question)] = { answer: a.answer, source };
  return done;
}

const report = (f) => {
  const n = (s) => Object.values(f.answers).filter((a) => a.source === s).length;
  app(`/jobs/${f.jobId}/applications/${f.appId}/filled`, "POST", { fields: f.filled.length, resume_attached: f.attached, cover_letter_attached: f.coverAttached,
    from_memory: n("saved"), by_ai: n("ai"), left_empty: Math.min(500, f.questions.length + f.missing.length) }).catch(() => {});
};

/* One pass over what is on the page now: the first page of the form, or its next step. */
export async function fillPage(f) {
  const res = await inTab(f.tabId, applyForm, ["fill", f.payload]);
  if (!res) throw cant("Chrome doesn't let us into this page. Reload the page and try again.");
  const frames = res.map((r) => ({ frame: r.frameId, ...r.result }));
  if (!frames.some((x) => x.found)) throw cant("There's no application form on this page yet. Open the form, then press Fill this form.");
  f.filled = [...new Set([...f.filled, ...frames.flatMap((x) => (x.filled || []).map(clean))])];
  f.attached ||= frames.some((x) => x.attached);
  f.coverAttached ||= frames.some((x) => x.coverAttached);
  f.personal = frames.reduce((n, x) => n + (x.sensitive || 0), 0);
  f.missing = [...new Set(frames.flatMap((x) => x.missing || []))];
  const qs = frames.flatMap((x) => (x.questions || []).map((q) => ({ ...q, key: `${x.frame}|${q.ref}` })));
  let done = new Set();
  const known = qs.filter((q) => !onlyThisCompany(q.question));
  if (known.length) {
    const r = await app(`/jobs/${f.jobId}/apply/match`, "POST", { questions: known.slice(0, 80).map((q) => ({ ref: q.key, question: q.question, kind: q.kind, options: q.options, max_chars: q.max_chars, custom: !!q.custom })) }).catch(() => ({ answers: [] }));
    done = await put(f, r.answers.map((a) => ({ key: a.ref, answer: a.answer, question: qs.find((q) => q.key === a.ref)?.question || "" })), "saved");
  }
  f.questions = qs.filter((q) => !done.has(q.key));
  f.forYou = f.forYou.filter((k) => f.questions.some((q) => q.key === k));
  report(f);
}

export const forAI = (f) => f.questions.filter((q) => isOpenQuestion(q) && !f.forYou.includes(q.key));

export async function answerWithAI(f) {
  const batch = forAI(f).slice(0, AI_BATCH);
  const r = await app(`/jobs/${f.jobId}/apply/ai-answers`, "POST", { questions: batch.map((q) => ({ ref: q.key, question: q.question, kind: q.kind, max_chars: q.max_chars })) });
  const done = await put(f, r.answers.map((a) => ({ key: a.ref, answer: a.answer, question: batch.find((q) => q.key === a.ref)?.question || "" })), "ai");
  f.forYou.push(...(r.left_to_you || []));
  f.questions = f.questions.filter((q) => !done.has(q.key));
  report(f);
  return done.size;
}

export async function stillEmpty(f) {
  const res = await inTab(f.tabId, applyForm, ["check", null]);
  if (!res) throw cant("Chrome doesn't let us into this page. Reload the page and try again.");
  return res.flatMap((r) => (r.result.empty || []).map((x) => ({ key: `${r.frameId}|${x.ref}`, label: x.label })));
}
export const showField = (f, key) => inTab(f.tabId, applyForm, ["focus", { ref: key.split("|")[1] }], Number(key.split("|")[0]));

/* What was sent, with the source of each answer. The page's watcher reports every answer it saw on Submit (it leaves out
   personal questions); one that differs from what we put in was changed by the user, so it is theirs. */
export function proofAnswers(f) {
  const out = f.filled.map((q) => ({ question: q, answer: "", source: "profile" }));
  const seen = new Set(f.filled);
  for (const a of f.userAnswers) {
    const q = clean(a.question);
    if (seen.has(q)) continue;
    seen.add(q);
    const ours = f.answers[q];
    out.push({ question: q, answer: a.answer, source: ours && ours.answer.trim() === a.answer.trim() ? ours.source : "you" });
  }
  for (const [q, a] of Object.entries(f.answers)) if (q && !seen.has(q)) out.push({ question: q, ...a });
  return out.filter((a) => a.question).map((a) => ({ ...a, question: a.question.slice(0, 300), answer: a.answer.slice(0, 5000) })).slice(0, 150);
}
