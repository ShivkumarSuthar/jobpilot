/** The user app's left menu folded to icons: kept per browser. */
const KEY = "aa:side-collapsed";

export function sideCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false; // no storage: open, as for a new visitor
  }
}

export function keepSideCollapsed(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* no storage: it stays as chosen until the next load */
  }
}
