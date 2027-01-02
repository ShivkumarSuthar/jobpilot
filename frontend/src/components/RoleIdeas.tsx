"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** The same work under the other names companies use ("React Developer" beside "Frontend Developer"), from the resume and
 *  the skills typed here. One press adds it; nothing is shown when there is nothing to add. */
export function RoleIdeas({ roles, skills, onAdd }: { roles: string[]; skills: string[]; onAdd: (roles: string[]) => void }) {
  const [ideas, setIdeas] = useState<string[]>([]);
  const key = skills.join("|");

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api.suggestRoles(key ? key.split("|") : []).then((got) => alive && setIdeas(got.roles), () => {});
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key]);

  const have = new Set(roles.map((r) => r.toLowerCase()));
  const left = ideas.filter((r) => !have.has(r.toLowerCase()));
  if (left.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] text-[var(--grey)]">From your skills:</span>
      {left.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onAdd([...roles, r])}
          className="focus-ring rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
        >
          + {r}
        </button>
      ))}
      {left.length > 1 && (
        <button type="button" onClick={() => onAdd([...roles, ...left])} className="focus-ring rounded px-1 text-[12px] font-semibold text-[var(--ink)] hover:underline">
          Add all
        </button>
      )}
    </div>
  );
}
