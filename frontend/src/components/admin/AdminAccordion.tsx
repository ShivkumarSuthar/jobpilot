"use client";

import { ChevronDown } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ADMIN_ITEM_EVENT, itemFromLocation, showAdminItem } from "@/lib/adminTabs";

type GroupCtx = {
  openId: string | null;
  hasOpened: (id: string) => boolean;
  toggle: (id: string) => void;
};

const AccordionCtx = createContext<GroupCtx | null>(null);

/** Groups Admin sections into a clean single-open accordion stack with lazy mounting. The open panel is in the
    address (/admin/ops/errors), so refresh, back/forward and shared links open the same panel. */
export function AdminAccordionGroup({
  defaultOpen,
  children,
}: {
  defaultOpen: string;
  children: ReactNode;
}) {
  const [openId, setOpenId] = useState<string | null>(defaultOpen || null);
  const [opened, setOpened] = useState<Record<string, boolean>>(() =>
    defaultOpen ? { [defaultOpen]: true } : {},
  );

  const openPanel = (next: string | null) => {
    setOpenId(next);
    if (next) setOpened((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
  };

  // The panel named in the address wins over the default; follow it on back/forward and on links that open one
  useEffect(() => {
    const sync = () => {
      const item = itemFromLocation(window.location.pathname);
      if (item) openPanel(item);
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener(ADMIN_ITEM_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(ADMIN_ITEM_EVENT, sync);
    };
  }, []);

  function toggle(id: string) {
    const next = openId === id ? null : id;
    openPanel(next);
    showAdminItem(next);
  }

  return (
    <AccordionCtx.Provider
      value={{
        openId,
        hasOpened: (id: string) => openId === id || Boolean(opened[id]),
        toggle,
      }}
    >
      <div className="space-y-3">{children}</div>
    </AccordionCtx.Provider>
  );
}

export function AdminAccordionItem({
  id,
  title,
  subtitle,
  icon,
  badge,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
}) {
  const ctx = useContext(AccordionCtx);
  const [localOpen, setLocalOpen] = useState(false);
  const [localOpened, setLocalOpened] = useState(false);
  const isOpen = ctx ? ctx.openId === id : localOpen;
  const isMounted = ctx ? ctx.hasOpened(id) : localOpen || localOpened;

  const onToggle = () => {
    if (ctx) {
      ctx.toggle(id);
    } else {
      setLocalOpen((v) => {
        const next = !v;
        if (next) setLocalOpened(true);
        return next;
      });
    }
  };

  return (
    <div className="rounded-[22px] bg-[var(--surface)] shadow-[0_0_0_1px_var(--line)] overflow-hidden transition-colors">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={`admin-acc-${id}`}
        className="focus-ring flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[var(--panel)]/60 sm:px-6"
      >
        <div className="flex min-w-0 items-center gap-3">
          {icon && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--mint)] text-[var(--gdark)] [&_svg]:h-4 [&_svg]:w-4 dark:bg-accent-soft dark:text-accent">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold tracking-tight">{title}</span>
              {badge}
            </div>
            {subtitle && <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>}
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${isOpen ? "rotate-180 text-foreground" : ""}`}
        />
      </button>

      {isMounted && (
        <div
          id={`admin-acc-${id}`}
          hidden={!isOpen}
          className="admin-accordion-body border-t border-border"
        >
          {children}
        </div>
      )}
    </div>
  );
}
