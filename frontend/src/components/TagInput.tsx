"use client";

import { X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

/** Chips you type: Enter or a comma adds one (duplicates ignored), Backspace on an empty box removes the last. */
export function TagInput({
  value,
  onChange,
  placeholder = "Add...",
  tone = "accent",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  tone?: "accent" | "bad";
}) {
  const [text, setText] = useState("");

  function add(raw: string) {
    const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const i of items) if (!next.some((v) => v.toLowerCase() === i.toLowerCase())) next.push(i);
    if (next.length !== value.length) onChange(next);
    setText("");
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === "Enter" || e.key === ",") && text.trim()) {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  const chip =
    tone === "bad"
      ? "bg-surface-2 text-foreground"
      : "bg-accent-soft text-accent";

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background px-2 py-1.5 transition focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--ring)]">
      {value.map((v) => (
        <span key={v} className={`inline-flex items-center gap-1 rounded-lg py-0.5 pr-1 pl-2.5 text-xs font-medium ${chip}`}>
          {v}
          <button
            type="button"
            onClick={() => onChange(value.filter((x) => x !== v))}
            className="rounded p-0.5 opacity-60 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
            aria-label={`Remove ${v}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => text.trim() && add(text)}
        placeholder={value.length ? "" : placeholder}
        className="h-7 min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted"
      />
    </div>
  );
}
