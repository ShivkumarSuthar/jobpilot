"use client";

import { Download, Loader2 } from "lucide-react";
import { use, useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Print view of a cover letter: the browser's print dialog -> "Save as PDF". */
export default function PrintCoverLetterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .job(Number(id))
      .then((j) => {
        if (!j.cover_letter) throw new Error("This job has no cover letter yet.");
        setText(j.cover_letter);
        document.title = `Cover letter - ${j.company}`.replace(/[\\/:*?"<>|]/g, "");
        setTimeout(() => window.print(), 400);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the cover letter"));
  }, [id]);

  return (
    <div className="min-h-screen bg-neutral-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4 text-sm text-neutral-700">
        <span>In the print window choose <b>Save as PDF</b> as the destination.</span>
        {text && (
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-neutral-600 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
          >
            <Download className="h-4 w-4" /> Save as PDF
          </button>
        )}
      </div>
      {error ? (
        <p className="text-center text-sm text-neutral-600">{error}</p>
      ) : text !== null ? (
        <div className="resume-doc mx-auto max-w-[210mm] bg-white px-14 py-14 text-[14px] leading-relaxed whitespace-pre-line text-neutral-900 shadow-lg print:shadow-none">
          {text}
        </div>
      ) : (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-neutral-400" />
      )}
    </div>
  );
}
