"use client";

import { useEffect } from "react";
import { captureReferral } from "@/lib/referral";

/** Keeps the code from a friend's invite link (?ref=CODE) on whatever page it lands on. Draws nothing. */
export function ReferralCapture() {
  useEffect(() => {
    captureReferral();
  }, []);
  return null;
}
