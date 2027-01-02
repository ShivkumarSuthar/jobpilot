"use client";

import { useEffect, useState } from "react";

/* What a page showed last, kept while the site is open. Going back to a tab draws it at once and the new answer replaces it
   when it comes; before, every visit began with an empty skeleton although the same list had just been on screen.
   Only in this browser tab's memory, and emptied when the account changes or logs out (lib/api.ts). */
const kept = new Map<string, unknown>();

export const isKept = (key: string) => kept.has(key);
export const forgetKept = () => kept.clear();

/** useState that starts with what this page had last time. `key` = page:name. */
export function useKept<T>(key: string, first: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : first));
  useEffect(() => {
    if (value !== first) kept.set(key, value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `first` is a constant such as null
  }, [key, value]);
  return [value, setValue];
}
