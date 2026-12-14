"use client";

import { useEffect } from "react";
import { onPaletteBroadcast } from "@/lib/palette";

/* Every page: switch to a brand palette the admin just saved in another tab (lib/palette.ts). */
export function ThemeSync() {
  useEffect(() => onPaletteBroadcast(), []);
  return null;
}
