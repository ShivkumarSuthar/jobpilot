/* Login and setup happen here, on the website, also for someone who came from the extension (user, 2027-01-02). The
   extension opens EXT_CONTINUE in a new tab and waits until that tab reaches /extension/signed-in; then it closes the
   tab and the person is back on their job. The mark says that setup was opened from there, so its end goes back too. */
export const EXT_CONTINUE = "/extension/continue";
export const EXT_DONE = "/extension/signed-in";
const KEY = "aa_from_extension";

export function markFromExtension(on: boolean) {
  try {
    if (on) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked: setup ends on the dashboard, the extension sees the login by itself */
  }
}

export function cameFromExtension(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
