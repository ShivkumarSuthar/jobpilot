"use client";

import { useCallback, useEffect, useState } from "react";

/** A view choice that lives in the address (?view=media), so a link to it opens the same view.
    The default value is left out of the address. Uses replaceState: switching views doesn't fill the back button. */
export function useUrlParam<T extends string>(key: string, fallback: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(fallback);

  useEffect(() => {
    const read = () => {
      const v = new URLSearchParams(window.location.search).get(key) as T | null;
      setValue(v && allowed.includes(v) ? v : fallback);
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- allowed is a constant list
  }, [key, fallback]);

  const set = useCallback(
    (v: T) => {
      setValue(v);
      const q = new URLSearchParams(window.location.search);
      if (v === fallback) q.delete(key);
      else q.set(key, v);
      const qs = q.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
    },
    [key, fallback],
  );

  return [value, set];
}
