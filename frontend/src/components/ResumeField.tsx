"use client";

import { FileUp } from "lucide-react";
import { useRef } from "react";
import { inputCls } from "./AuthForm";

/* Resume input for the free tools: a file (PDF, TXT, MD up to 5 MB) or pasted text. */
export function ResumeField({
  file,
  text,
  paste,
  onFile,
  onText,
  onPaste,
}: {
  file: File | null;
  text: string;
  paste: boolean;
  onFile: (f: File | null) => void;
  onText: (t: string) => void;
  onPaste: (p: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div>
      {paste ? (
        <textarea
          value={text}
          onChange={(e) => onText(e.target.value)}
          rows={8}
          placeholder="Paste your whole resume text here"
          className={`${inputCls} leading-relaxed`}
          aria-label="Resume text"
        />
      ) : (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="focus-ring flex w-full flex-col items-center rounded-[16px] border-2 border-dashed border-border px-6 py-8 text-center transition hover:border-foreground"
        >
          <FileUp className="mb-2 h-6 w-6" aria-hidden />
          <span className="text-sm font-medium">{file ? file.name : "Choose your resume (PDF, TXT or MD, up to 5 MB)"}</span>
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.txt,.md"
        className="hidden"
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      <button type="button" onClick={() => onPaste(!paste)} className="mt-2 text-xs font-medium text-muted underline">
        {paste ? "Upload a file instead" : "Or paste the text"}
      </button>
    </div>
  );
}

/** Whether the resume part of a tool form is filled in enough to submit. */
export function resumeReady(file: File | null, text: string, paste: boolean): boolean {
  return paste ? text.trim().length >= 200 : Boolean(file);
}

export function appendResume(form: FormData, file: File | null, text: string, paste: boolean): void {
  if (file && !paste) form.append("file", file);
  else form.append("text", text);
}
