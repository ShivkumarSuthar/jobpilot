/* Talks to the ApplyAlter Chrome extension on this page (extension/bridge.js). No answer = not installed, or a version
   from before Auto apply could be started here. */

function ask(type: "hello" | "auto-apply", waitMs: number): Promise<boolean | null> {
  return new Promise((resolve) => {
    const id = `${Date.now()}-${Math.random()}`;
    const done = (v: boolean | null) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(v);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.from === "applyalter-extension" && e.data.id === id) done(!!e.data.ok);
    };
    const timer = setTimeout(() => done(null), waitMs);
    window.addEventListener("message", onMessage);
    window.postMessage({ to: "applyalter-extension", type, id }, window.location.origin);
  });
}

export const hasExtension = async () => (await ask("hello", 400)) === true;

/** Opens the panel on Auto apply and starts it. Call it straight from a click: Chrome opens a panel only then.
    False = the panel didn't open by itself; it starts when the user clicks the extension's icon. */
export const openAutoApply = async () => (await ask("auto-apply", 3000)) === true;
