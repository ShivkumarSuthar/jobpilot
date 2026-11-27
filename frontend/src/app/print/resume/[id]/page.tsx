"use client";

import { Download, Loader2 } from "lucide-react";
import { use, useEffect, useState } from "react";
import { ResumeDocument } from "@/components/ResumeDocument";
import { api } from "@/lib/api";
import type { TailoredResume } from "@/lib/types";

/** Print view of a tailored resume: opens the browser's print dialog, where "Save as PDF" gives the file. */
export default function PrintResumePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [resume, setResume] = useState<TailoredResume | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .job(Number(id))
      .then((j) => {
        if (!j.tailored_resume) throw new Error("This job has no tailored resume yet.");
        setResume(j.tailored_resume);
        // The PDF file name comes from the page title.
        document.title = `${j.tailored_resume.name || "Resume"} - ${j.company}`.replace(/[\\/:*?"<>|]/g, "");
        setTimeout(() => window.print(), 400);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the resume"));
  }, [id]);

  return (
    <div className="min-h-screen bg-neutral-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4 text-sm text-neutral-700">
        <span>In the print window choose <b>Save as PDF</b> as the destination.</span>
        {resume && (
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-600 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
          >
            <Download className="h-4 w-4" /> Save as PDF
          </button>
        )}
      </div>
      {error ? (
        <p className="text-center text-sm text-neutral-600">{error}</p>
      ) : resume ? (
        <div className="shadow-lg print:shadow-none">
          <ResumeDocument resume={resume} />
        </div>
      ) : (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-neutral-400" />
      )}
    </div>
  );
}
