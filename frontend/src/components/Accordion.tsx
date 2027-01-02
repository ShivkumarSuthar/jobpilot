"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

/**
 * One section of a page as an accordion row: a heading you click to open or close.
 * Closed content stays mounted (only hidden), so half-typed form input is never lost.
 * `defaultOpen` may become true later (after loading) and opens it then.
 * With an `id`, a link to `#id` (e.g. /account#coins) opens the section and scrolls to it, and opening it by hand
 * puts `#id` in the address.
 */
export function Accordion({
  id,
  icon,
  title,
  desc,
  aside,
  defaultOpen = false,
  children,
}: {
  id?: string;
  icon?: ReactNode;
  title: ReactNode;
  desc?: ReactNode;
  aside?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  // defaultOpen can turn true after data loads (no resume yet, coins running low): open then, never auto-close
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  useEffect(() => {
    if (!id) return;
    const sync = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [id]);

  return (
    <section id={id} className="card scroll-mt-24 overflow-clip">
      <div className="flex items-center gap-3 px-4 sm:px-5">
        <button
          type="button"
          onClick={() => {
            const next = !open;
            setOpen(next);
            // the open section is in the address (/account#payments), so it can be shared or refreshed
            if (!id) return;
            const here = `${window.location.pathname}${window.location.search}`;
            if (next) window.history.replaceState(window.history.state, "", `${here}#${id}`);
            else if (window.location.hash === `#${id}`) window.history.replaceState(window.history.state, "", here);
          }}
          aria-expanded={open}
          aria-controls={bodyId}
          className="focus-ring flex min-w-0 flex-1 items-center gap-3 py-4 text-left"
        >
          {icon && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 text-foreground [&_svg]:h-[18px] [&_svg]:w-[18px]">
              {icon}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">{title}</span>
            {desc && <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-muted">{desc}</span>}
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {aside}
      </div>
      <div id={bodyId} hidden={!open} className="border-t border-border px-4 py-5 sm:px-5">
        {children}
      </div>
    </section>
  );
}
