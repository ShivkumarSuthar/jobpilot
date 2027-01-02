/* How our pages talk to our extension: window messages (extension/site.js puts itself on our pages and answers). */

export type Due = { linkedin: boolean; naukri: boolean };
/** `text` = the result in a word or two ("12 added"); `off` = taken out of the list by the person. */
export type SetupRunStep = { id: string; title: string; status: string; site?: string; text?: string; off?: boolean; n?: number };
/** The setup going on in another tab. `over` = gone through to the end; not `on` and not `over` = its tab was closed before. */
export type SetupRun = { on: boolean; over: boolean; undo?: boolean; part?: string; phase?: "read" | "list" | "do" | "check"; steps: SetupRunStep[] };
type Answer = { ok: boolean; what?: Due | null; none?: boolean; run?: SetupRun };
export const FROM = "applyalter-extension";

let count = 0;
/** Null = nobody answered in time: no extension, or one from before "Start". */
export function ask(what: "hello" | "due" | "start" | "front" | "setup" | "run" | "show" | "old", more: Record<string, unknown> = {}, wait = 15_000): Promise<Answer | null> {
  const re = `${Date.now()}-${++count}`;
  return new Promise((resolve) => {
    const done = (r: Answer | null) => {
      window.removeEventListener("message", hear);
      window.clearTimeout(timer);
      resolve(r);
    };
    const hear = (e: MessageEvent) => {
      if (e.source === window && e.origin === location.origin && e.data?.from === FROM && e.data.re === re) done(e.data as Answer);
    };
    const timer = window.setTimeout(() => done(null), wait);
    window.addEventListener("message", hear);
    window.postMessage({ to: FROM, re, do: what, ...more }, location.origin);
  });
}

/** Is the extension here, and new enough to answer? */
export const extensionHere = async () => !!(await ask("hello", {}, 700));
