/* Gets jobs ready, one step at a time. The server says which step is next (from what is already saved) and lends it to
   one window; the AI work and the sparks are the normal job APIs. Nothing is decided twice, so closing the panel
   in the middle is safe: the next one goes on from what exists. */
import { app, ar } from "./lib.js";

export const STEP_NAMES = { score: "Match score", resume: "Resume for this job", cover_letter: "Cover letter" };

export function runStep(got) {
  const job = `/jobs/${got.job_id}`;
  if (got.step === "score") return app(`${job}/score`, "POST", {});
  if (got.step === "resume") return got.from_job_id ? app(`${job}/resume/reuse`, "POST", { from_job_id: got.from_job_id, adapt: true }) : app(`${job}/resume`, "POST", {});
  return app(`${job}/cover-letter`, "POST", {});
}

/* One step of one job. Returns null, or why the queue has to stop: {code, message}. */
export async function step(itemId) {
  let got;
  try {
    got = await ar(`/items/${itemId}/claim`, "POST");
  } catch (e) {
    return e.code === "nothing" ? null : { code: e.code || "server", message: e.message };
  }
  try {
    await runStep(got);
  } catch (e) {
    // No answer: it may still be running there. The step stays lent, so it isn't started (and paid) a second time.
    if (e.status === 0) return { code: "lost", message: e.message };
    const stop = e.status === 402 ? "sparks" : e.code === "verify" ? "verify" : e.status === 401 ? "login" : "";
    await ar(`/items/${itemId}/release`, "POST", { error: stop ? "" : e.message }).catch(() => {});
    return stop ? { code: stop, message: e.message } : null;
  }
  await ar(`/items/${itemId}/release`, "POST", {}).catch(() => {}); // not needed: the saved result already ends it
  return null;
}

/* Works through the queue while the panel is open. `changed(queue)` after every step, `halted(why)` when it stops. */
export function makeQueue({ changed, halted, unfit }) {
  let running = false;
  let again = false;
  let timer = null;
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(run, ms); };

  async function run() {
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    try {
      for (;;) {
        again = false;
        const q = await ar("/queue");
        changed(q);
        if (!q.session || q.session.status !== "running") break;
        if (q.items.some((i) => i.state === "preparing")) { later(5000); break; } // here before a reload, or in another window
        const next = q.items.find((i) => i.state === "waiting" && i.auto);
        if (!next) break;
        if (await unfit?.(next)) continue;
        changed({ ...q, items: q.items.map((i) => (i.id === next.id ? { ...i, state: "preparing" } : i)) });
        const stop = await step(next.id);
        if (stop && (stop.code === "busy" || stop.code === "lost")) { later(5000); changed(await ar("/queue")); break; }
        if (stop) { changed(await ar("/queue")); halted(stop); break; }
      }
    } catch (e) {
      halted({ code: e.status === 401 ? "login" : "server", message: e.message });
    } finally {
      running = false;
      if (again) run();
    }
  }
  return { run, stop: () => clearTimeout(timer) };
}
