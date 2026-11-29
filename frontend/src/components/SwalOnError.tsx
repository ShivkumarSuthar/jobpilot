"use client";

import { useEffect, useRef } from "react";
import { swalError } from "./Toast";

/** Fires the SweetAlert-style error popup whenever an ErrorBox displays a new error message. */
export function SwalOnError({ message }: { message: string }) {
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!message || last.current === message) return;
    last.current = message;
    swalError(message);
  }, [message]);

  return null;
}
