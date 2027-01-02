"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { isSettingsPath, settingsTabOf, showSettingsTab, useAccountPart, useSettingsTab, type AccountPart, type SettingsTab } from "@/lib/settingsNav";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import { displayName, useUser } from "./Nav";

const SETTINGS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "apply", label: "Apply profile" },
  { id: "search", label: "Job search" },
];
const ACCOUNT: { id: AccountPart; hash: string; label: string }[] = [
  { id: "profile", hash: "", label: "Account" },
  { id: "billing", hash: "#coins", label: "Sparks & billing" },
  { id: "more", hash: "#more", label: "Invite & your data" },
];

/**
 * The fixed part of Settings and Account: title and left menu. It stays on screen while the right side loads or
 * changes (AppRouteViewport draws it around both pages). `path` = where the user is going, so the menu follows the
 * click at once.
 */
export function SettingsFrame({ path, children }: { path: string; children: ReactNode }) {
  const me = useUser();
  const pathname = usePathname();
  const tabNow = useSettingsTab();
  const part = useAccountPart();
  const inSettings = isSettingsPath(path);
  // still on the other page: the address says where it goes, not the tab we last saw
  const tab = isSettingsPath(pathname) ? tabNow : settingsTabOf(path);
  const menu = useRef<HTMLElement>(null);
  const open = inSettings ? tab : `account-${part}`;

  // phones: the menu is a row that scrolls sideways; the open item is always in view
  useEffect(() => {
    const row = menu.current;
    const item = row?.querySelector<HTMLElement>("[aria-current=page]");
    if (row && item && row.scrollWidth > row.clientWidth) row.scrollTo({ left: item.offsetLeft - 16, behavior: "smooth" });
  }, [open]);

  const cls = (on: boolean) =>
    `focus-ring block shrink-0 rounded-[12px] px-3 py-2.5 text-[14px] whitespace-nowrap transition lg:w-full ${
      on ? "bg-[var(--surface-2)] font-semibold text-[var(--ink)]" : "text-[var(--anav-text)] hover:bg-[var(--panel)] dark:text-[var(--grey)]"
    }`;

  return (
    <div className="space-y-5 pb-20">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">Settings</h1>
        <p className="mt-1.5 truncate text-[14px] text-[var(--muted)]">
          {me ? [displayName(me.name, me.email), me.email].filter(Boolean).join(" · ") : "\u00a0"}
        </p>
      </div>

      <div className="grid grid-cols-12 gap-[14px]">
        <nav
          ref={menu}
          aria-label="Settings sections"
          className="relative col-span-12 flex gap-1 self-start overflow-x-auto rounded-[20px] bg-[var(--surface)] p-2 shadow-[0_0_0_1px_var(--line)] [scrollbar-width:none] lg:sticky lg:top-0 lg:col-span-3 lg:block lg:space-y-1 lg:p-3"
        >
          {!EXTENSION_ONLY &&
            SETTINGS.map((t) => (
              <Link
                key={t.id}
                href={`/settings/${t.id}`}
                aria-current={inSettings && tab === t.id ? "page" : undefined}
                onClick={(e) => {
                  if (!isSettingsPath(window.location.pathname) || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  e.preventDefault();
                  showSettingsTab(t.id);
                }}
                className={cls(inSettings && tab === t.id)}
              >
                {t.label}
              </Link>
            ))}
          {!EXTENSION_ONLY && <span className="my-1 w-px shrink-0 bg-[var(--line)] lg:mx-3 lg:my-2 lg:block lg:h-px lg:w-auto" aria-hidden />}
          {ACCOUNT.map((a) => (
            <Link
              key={a.id}
              href={`/account${a.hash}`}
              aria-current={!inSettings && part === a.id ? "page" : undefined}
              className={cls(!inSettings && part === a.id)}
            >
              {a.label}
            </Link>
          ))}
        </nav>
        <div className="col-span-12 min-w-0 lg:col-span-9">{children}</div>
      </div>
    </div>
  );
}
