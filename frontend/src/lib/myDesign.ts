"use client";

/**
 * "My design" (decided 2026-12-20): a resume PDF in the look of the file the user uploaded. A Word file gets the
 * new words written into it (backend agent/docx_fill.py); a PDF has its fonts, sizes and spacing read and redrawn
 * (agent/pdf_style.py). Offered only when a Word or PDF file was uploaded (GET /api/resume file_kind).
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type ResumeFileKind = "docx" | "pdf" | null;

export const MY_DESIGN = { id: "original" as const, name: "My design", tag: "Your uploaded file" };

export function myDesignDesc(kind: ResumeFileKind): string {
  return kind === "docx"
    ? "Your own Word file with the new words written in: same fonts, spacing and layout."
    : "Fonts, sizes and spacing taken from the PDF you uploaded.";
}

/** The kind of resume file the user uploaded: undefined while loading, null when there is none. */
export function useResumeFileKind(enabled = true): ResumeFileKind | undefined {
  const [kind, setKind] = useState<ResumeFileKind | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .resume()
      .then((r) => live && setKind(r.file_kind ?? null))
      .catch(() => live && setKind(null));
    return () => {
      live = false;
    };
  }, [enabled]);
  return kind;
}
