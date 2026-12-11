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

/** Writes one query value into the address without a navigation (null or "" removes it). */
export function setUrlParam(key: string, value: string | null) {
  if (typeof window === "undefined") return;
  const q = new URLSearchParams(window.location.search);
  if (value) q.set(key, value);
  else q.delete(key);
  const qs = q.toString();
  const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`)
    window.history.replaceState(window.history.state, "", next);
}

/** Reads one query value from the address ("" when missing). */
export function getUrlParam(key: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(key) || "";
}

/** Free-text state (a search box, an opened record id) kept in the address, so a refresh or a shared link
    lands on the same place. The fallback is left out of the address. */
export function useUrlText(key: string, fallback = ""): [string, (v: string) => void] {
  const [value, setValue] = useState(fallback);
  useEffect(() => {
    const read = () => setValue(getUrlParam(key) || fallback);
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [key, fallback]);
  const set = useCallback(
    (v: string) => {
      setValue(v);
      setUrlParam(key, v === fallback ? null : v);
    },
    [key, fallback],
  );
  return [value, set];
}
