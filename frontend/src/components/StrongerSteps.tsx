"use client";

/* "Make it stronger": a few tap-to-answer questions built from the tailored resume (ownership, scale, problems
   solved, client work, mentoring). One question at a time; its parts open one after another like an accordion.
   Every answer becomes a true line; "Other" lets the person say it in their own words. One Apply sends it all
   as one refine. Nothing is written that the person didn't pick. */
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import type { StrongerQuestion } from "@/lib/types";

const OWN = "__own";
const NS = "__ns";
type Ans = { picks: string[]; own: string; f: string; fOwn: string };
const EMPTY: Ans = { picks: [], own: "", f: "", fOwn: "" };

function mainDone(q: StrongerQuestion, a: Ans) {
  return a.picks.length > 0 && (!a.picks.includes(OWN) || !!a.own.trim());
}
function isDone(q: StrongerQuestion, a: Ans) {
  if (!mainDone(q, a)) return false;
  if (a.picks.includes(NS) || q.multi || !q.follow || a.picks.includes(OWN)) return true;
  return !!a.f && (a.f !== OWN || !!a.fOwn.trim());
}
function followText(a: Ans) {
  return a.f === OWN ? a.fOwn.trim() : a.f === NS ? "" : a.f;
}
/** The lines an answer produces (what we'll write). */
function linesFor(q: StrongerQuestion, a: Ans): string[] {
  if (!mainDone(q, a) || a.picks.includes(NS)) return [];
  const f = followText(a);
  const out = a.picks
    .filter((p) => p !== OWN)
    .map((p) => {
      const o = q.options.find((x) => x.label === p);
      const line = o?.line || p;
      return line.includes("{f}") ? line.replace(/\s*\{f\}\s*/, f ? ` ${f} ` : " ").replace(/\s+/g, " ").trim() : line;
    });
  if (a.picks.includes(OWN) && a.own.trim()) out.push(`In your words: “${a.own.trim()}${f ? ` · ${f}` : ""}”`);
  return out;
}

export function StrongerSteps({
  jobId,
  refining,
  onRefine,
}: {
  jobId: number;
  refining: boolean;
  onRefine: (note: string) => Promise<boolean>;
}) {
  const toast = useToast();
  const [qs, setQs] = useState<StrongerQuestion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [i, setI] = useState(0);
  const [open, setOpen] = useState<"m" | "f">("m");
  const [ans, setAns] = useState<Record<number, Ans>>({});
  const [end, setEnd] = useState(false);
  const [extra, setExtra] = useState("");

  async function start() {
    setLoading(true);
    try {
      const r = await api.resumeQuestions(jobId);
      if (!r.questions.length) toast("Your resume already answers what we'd ask. Nothing to add.", "info");
      setQs(r.questions);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't load the questions. Try again.", "error");
    } finally {
      setLoading(false);
    }
  }

  if (!qs || !qs.length) {
    return (
      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-semibold">Make it stronger</p>
            <p className="text-[12.5px] text-[var(--muted)]">
              A few quick questions about what you really did: what you owned, how many used it, what you fixed. Tap what&apos;s true, we write the line.
            </p>
          </div>
          <Button variant="primary" loading={loading} onClick={start}>
            Start · free
          </Button>
        </div>
      </section>
    );
  }

  const n = qs.length;
  const all = qs.map((q, k) => ({ q, a: ans[k] ?? EMPTY }));
  const ready = all.flatMap(({ q, a }) => linesFor(q, a).map((line) => ({ job: q.job, q: q.q, line })));
  const set = (k: number, patch: Partial<Ans>) => setAns((s) => ({ ...s, [k]: { ...(s[k] ?? EMPTY), ...patch } }));

  async function apply() {
    const facts = ready.map((r) =>
      r.line.startsWith("In your words:") ? `- At ${r.job}: ${r.q} ${r.line.replace("In your words: ", "")}` : `- At ${r.job}: ${r.line}`,
    );
    if (extra.trim()) facts.push(`- ${extra.trim()}`);
    if (!facts.length) return;
    const note =
      "The candidate confirmed these facts about their own work. Write each in as a strong, honest bullet under that job " +
      "(rewrite the wording to fit; keep their meaning; add no numbers they didn't give):\n" +
      facts.join("\n");
    if (await onRefine(note)) {
      setAns({});
      setExtra("");
      setEnd(false);
      setI(0);
      setQs(null);
    }
  }

  const bars = (
    <div className="mt-3 flex gap-1" aria-hidden="true">
      {all.map(({ q, a }, k) => (
        <span
          key={k}
          className={`h-1 flex-1 rounded-full ${k === i && !end ? "bg-[var(--ink)]" : isDone(q, a) ? "bg-success" : "bg-[var(--line)]"}`}
        />
      ))}
    </div>
  );

  const head = (
    <div className="flex items-center gap-2">
      <b className="text-[14.5px]">Make it stronger</b>
      {ready.length > 0 && <span className="ml-auto text-[12.5px] font-semibold text-success">{ready.length} line{ready.length > 1 ? "s" : ""} stronger</span>}
    </div>
  );

  if (end) {
    return (
      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
        {head}
        {bars}
        <p className="mt-3 text-[16px] font-semibold">Your stronger lines</p>
        {ready.length ? (
          <div className="mt-2 flex flex-col gap-2">
            {ready.map((r, k) => (
              <div key={k} className="border-l-[3px] border-success py-0.5 pl-2.5 text-[13.5px]">
                <span className="block text-[10.5px] font-bold tracking-[0.05em] text-success uppercase">{r.job.split(" ·")[0]}</span>
                {r.line}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-[13px] text-[var(--muted)]">Nothing picked yet. Go back and tap what&apos;s true.</p>
        )}
        <input
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="Anything else to add? (optional)"
          className="focus-ring mt-3 h-9 w-full rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--background)] px-3 text-[13px]"
        />
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="text-[13px] text-[var(--muted)] hover:underline" onClick={() => setEnd(false)}>
            ← Back
          </button>
          <Button variant="primary" className="ml-auto" loading={refining} disabled={!ready.length && !extra.trim()} onClick={apply}>
            Add {ready.length || ""} to resume
          </Button>
        </div>
      </section>
    );
  }

  const q = qs[i];
  const a = ans[i] ?? EMPTY;
  const hasF = !!q.follow && !q.multi;
  const mDone = mainDone(q, a);
  const fOpen = hasF && mDone && !a.picks.includes(NS) && !a.picks.includes(OWN) && open === "f";
  const done = isDone(q, a);
  const preview = linesFor(q, a);

  function pick(v: string) {
    if (q.multi && v !== NS) {
      const cur = a.picks.filter((p) => p !== NS);
      set(i, { picks: cur.includes(v) ? cur.filter((p) => p !== v) : [...cur, v] });
      return;
    }
    const same = a.picks[0] === v;
    set(i, { picks: same ? [] : [v], f: "", fOwn: "" });
    setOpen(!same && v !== NS && v !== OWN && hasF ? "f" : "m");
  }
  function go(to: number) {
    if (to >= n) setEnd(true);
    else {
      setI(to);
      setOpen(to < i ? "f" : "m");
    }
  }

  const mainLabel = a.picks.map((p) => (p === OWN ? a.own.trim() : p === NS ? "Not sure" : p)).filter(Boolean).join(", ");

  return (
    <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
      {head}
      {bars}
      <p className="mt-3 text-[11.5px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
        {q.job} · {i + 1} of {n}
      </p>
      <p className="mt-0.5 text-[16px] leading-[1.35] font-semibold">{q.q}</p>
      {(q.why || q.tip) && (
        <p className="mt-1.5 rounded-[10px] bg-[var(--panel)] px-2.5 py-1.5 text-[12.5px] text-[var(--muted)]">
          {q.why && (
            <>
              <b className="text-[var(--foreground)]">Why we ask:</b> {q.why}
            </>
          )}
          {q.why && q.tip && <br />}
          {q.tip && (
            <>
              <b className="text-[var(--foreground)]">How to pick:</b> {q.tip}
            </>
          )}
        </p>
      )}

      <div className="mt-3 overflow-hidden rounded-[14px] border border-[var(--line)]">
        {fOpen ? (
          <Section n={1} state="done" title={q.q} value={mainLabel} onOpen={() => setOpen("m")} />
        ) : (
          <Section n={1} state="open" title={q.multi ? "Pick all that fit" : "Your answer"}>
            {q.options.map((o) => (
              <Opt key={o.label} label={o.label} hint={o.hint} on={a.picks.includes(o.label)} square={q.multi} onClick={() => pick(o.label)} />
            ))}
            <Opt label="Other" hint="say it in your own words" on={a.picks.includes(OWN)} square={q.multi} onClick={() => pick(OWN)} />
            {a.picks.includes(OWN) && (
              <OwnInput
                value={a.own}
                placeholder="e.g. the payments module"
                onChange={(v) => set(i, { own: v })}
              />
            )}
            {!q.multi && <Opt label="Not sure" on={a.picks.includes(NS)} dashed onClick={() => pick(NS)} />}
          </Section>
        )}
        {hasF &&
          q.follow &&
          (fOpen ? (
            <Section n={2} state="open" title={q.follow.q}>
              {q.follow.options.map((o) => (
                <Opt key={o.label} label={o.label} hint={o.hint} on={a.f === o.label} onClick={() => set(i, { f: a.f === o.label ? "" : o.label })} />
              ))}
              <Opt label="Other" hint="write it yourself" on={a.f === OWN} onClick={() => set(i, { f: a.f === OWN ? "" : OWN })} />
              {a.f === OWN && <OwnInput value={a.fOwn} placeholder="e.g. around 40" onChange={(v) => set(i, { fOwn: v })} />}
              <Opt label="Not sure" on={a.f === NS} dashed onClick={() => set(i, { f: a.f === NS ? "" : NS })} />
            </Section>
          ) : mDone && !a.picks.includes(NS) && !a.picks.includes(OWN) ? (
            <Section
              n={2}
              state={a.f ? "done" : "idle"}
              title={q.follow.q}
              value={a.f ? followText(a) || "Not sure" : ""}
              onOpen={() => setOpen("f")}
            />
          ) : !a.picks.includes(NS) && !a.picks.includes(OWN) ? (
            <Section n={2} state="lock" title={q.follow.q} />
          ) : null)}
      </div>

      {preview.length > 0 && (
        <div className="mt-3 border-l-[3px] border-success py-0.5 pl-2.5 text-[13.5px]">
          <span className="block text-[10.5px] font-bold tracking-[0.05em] text-success">WE&apos;LL WRITE</span>
          {preview.map((l, k) => (
            <span key={k} className="block">
              {l}
            </span>
          ))}
        </div>
      )}

      <div className="mt-3.5 flex items-center gap-2">
        {i > 0 && (
          <button type="button" className="text-[13px] text-[var(--muted)] hover:underline" onClick={() => go(i - 1)}>
            ← Back
          </button>
        )}
        <Button variant={done ? "primary" : "secondary"} className="ml-auto min-w-[96px] justify-center" onClick={() => go(i + 1)}>
          {done ? (i < n - 1 ? "Next →" : "See my lines") : "Skip →"}
        </Button>
      </div>
    </section>
  );
}

function Section({
  n,
  state,
  title,
  value,
  onOpen,
  children,
}: {
  n: number;
  state: "open" | "done" | "idle" | "lock";
  title: string;
  value?: string;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const num =
    state === "open"
      ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]"
      : state === "done"
        ? "border-success bg-success text-white"
        : "border-[var(--line)] text-[var(--muted)]";
  const inner = (
    <>
      <span className={`grid size-6 flex-none place-items-center rounded-full border-[1.5px] text-[12px] font-bold ${num}`}>{state === "done" ? "✓" : n}</span>
      <span className={`min-w-0 flex-1 text-[14px] ${state === "lock" ? "font-medium text-[var(--muted)]" : "font-semibold"}`}>
        {title}
        {value && <span className="block truncate text-[13px] font-normal text-[var(--muted)]">{value}</span>}
      </span>
      {onOpen && <span className="text-[12.5px] text-[var(--muted)] underline underline-offset-[3px]">Change</span>}
    </>
  );
  return (
    <div className="border-t border-[var(--line)] first:border-t-0">
      {onOpen ? (
        <button type="button" onClick={onOpen} className="focus-ring flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-[var(--panel)]">
          {inner}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-3.5 py-3">{inner}</div>
      )}
      {children && <div className="flex flex-col gap-1.5 pr-3.5 pb-3.5 pl-3.5 sm:pl-[50px]">{children}</div>}
    </div>
  );
}

function Opt({
  label,
  hint,
  on,
  square,
  dashed,
  onClick,
}: {
  label: string;
  hint?: string;
  on: boolean;
  square?: boolean;
  dashed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={square ? "checkbox" : "radio"}
      aria-checked={on}
      onClick={onClick}
      className={`focus-ring flex items-center gap-2.5 rounded-[11px] border-[1.5px] px-3 py-2 text-left text-[13.5px] transition-colors ${
        on ? "border-[var(--ink)] bg-[var(--panel)]" : `border-[var(--line)] bg-[var(--background)] hover:border-[var(--muted)] ${dashed ? "border-dashed text-[var(--muted)]" : ""}`
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-4 flex-none border-2 ${square ? "rounded-[4px]" : "rounded-full"} ${
          on ? (square ? "border-[var(--ink)] bg-[var(--ink)]" : "border-[5px] border-[var(--ink)]") : "border-[var(--muted)]"
        }`}
      />
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-[12px] text-[var(--muted)]">{hint}</span>}
      </span>
    </button>
  );
}

function OwnInput({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <input
      autoFocus
      value={value}
      maxLength={160}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="focus-ring h-9 w-full rounded-[10px] border-[1.5px] border-[var(--ink)] bg-[var(--background)] px-3 text-[13.5px]"
    />
  );
}
