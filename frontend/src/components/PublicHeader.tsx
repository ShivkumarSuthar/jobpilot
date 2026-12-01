"use client";

import { ChevronDown, FileCheck2, FilePenLine, Menu, Puzzle, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ThemeToggleButton } from "@/components/ThemeControl";
import { buttonClass } from "@/components/ui";
import type { CmsNavItem } from "@/lib/types";

export type HeaderSection = "home" | "builder" | "score" | "legal" | "auth";

type MenuLink = {
  href: string;
  label: string;
  note?: string;
  matchPrefixes?: string[];
  icon?: ReactNode;
  newTab?: boolean;
};

const DEFAULT_MAIN_LINKS: MenuLink[] = [
  { href: "/", label: "Home", matchPrefixes: ["/"] },
  { href: "/#features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/blog", label: "Blog", matchPrefixes: ["/blog"] },
];

const DEFAULT_TOOL_LINKS: MenuLink[] = [
  {
    href: "/resume-builder",
    label: "Resume builder",
    note: "3 ATS templates & live A4 preview",
    matchPrefixes: ["/resume-builder"],
    icon: <FilePenLine className="h-4 w-4" aria-hidden />,
  },
  {
    href: "/resume-score",
    label: "Resume score",
    note: "Benchmark against real job posts",
    matchPrefixes: ["/resume-score"],
    icon: <FileCheck2 className="h-4 w-4" aria-hidden />,
  },
  {
    href: "/#extension",
    label: "Chrome extension",
    note: "Autofill forms & side panel",
    icon: <Puzzle className="h-4 w-4" aria-hidden />,
  },
];

const DEFAULT_GUIDE_LINKS: MenuLink[] = [
  { href: "/#how", label: "How it works", note: "Setup to morning shortlist" },
  { href: "/#faq", label: "FAQ", note: "Common questions answered" },
];

const DEFAULT_LEGAL_LINKS: MenuLink[] = [
  { href: "/contact", label: "Contact us", note: "Support & business details", matchPrefixes: ["/contact"] },
  { href: "/privacy", label: "Privacy policy", note: "How your data is handled", matchPrefixes: ["/privacy"] },
  { href: "/terms", label: "Terms of use", note: "Service rules & coin terms", matchPrefixes: ["/terms"] },
  { href: "/refund-policy", label: "Refunds & cancellation", note: "Eligibility & timeline", matchPrefixes: ["/refund-policy"] },
];

let cachedNavPayload: { brand: string; nav: CmsNavItem[]; expires: number } | null = null;

export function invalidateHeaderNavCache() {
  cachedNavPayload = null;
}

function inferActive(pathname: string): HeaderSection | undefined {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/resume-builder")) return "builder";
  if (pathname.startsWith("/resume-score")) return "score";
  if (["/login", "/signup", "/forgot-password", "/reset-password", "/verify-email"].some((p) => pathname.startsWith(p))) {
    return "auth";
  }
  if (["/privacy", "/terms", "/contact", "/refund-policy"].some((p) => pathname.startsWith(p))) {
    return "legal";
  }
  return undefined;
}

function isItemActive(pathname: string, item: MenuLink): boolean {
  if (item.href === "/") return pathname === "/";
  if (item.matchPrefixes?.some((prefix) => (prefix === "/" ? pathname === "/" : pathname.startsWith(prefix)))) {
    return true;
  }
  if (item.href.startsWith("/") && !item.href.startsWith("/#")) {
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }
  return false;
}

function iconForHref(href: string): ReactNode {
  if (href.includes("resume-builder")) return <FilePenLine className="h-4 w-4" aria-hidden />;
  if (href.includes("resume-score")) return <FileCheck2 className="h-4 w-4" aria-hidden />;
  if (href.includes("extension")) return <Puzzle className="h-4 w-4" aria-hidden />;
  return undefined;
}

function mapCmsNav(items: CmsNavItem[], group: CmsNavItem["menu_group"]): MenuLink[] {
  return items
    .filter((i) => i.menu_group === group && i.resolved_href)
    .map((i) => ({
      href: i.resolved_href,
      label: i.label,
      note: i.subtitle || undefined,
      newTab: i.open_in_new_tab,
      icon: group === "tools" ? iconForHref(i.resolved_href) : undefined,
      matchPrefixes: i.resolved_href.startsWith("/") && !i.resolved_href.startsWith("/#") ? [i.resolved_href] : undefined,
    }));
}

function MenuItemRow({
  item,
  pathname,
  onSelect,
}: {
  item: MenuLink;
  pathname: string;
  onSelect: () => void;
}) {
  const active = isItemActive(pathname, item);
  return (
    <Link
      href={item.href}
      role="menuitem"
      target={item.newTab ? "_blank" : undefined}
      rel={item.newTab ? "noopener noreferrer" : undefined}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      className={`focus-ring flex items-start gap-2.5 rounded-lg px-2.5 py-2 transition ${active ? "bg-surface-2 text-foreground" : "text-foreground/90 hover:bg-surface-2/60"
        }`}
    >
      {item.icon && (
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${active ? "bg-background text-foreground" : "bg-surface-2 text-muted"}`}>
          {item.icon}
        </span>
      )}
      <span className="min-w-0">
        <span className={`block text-sm ${active ? "font-semibold" : "font-medium"}`}>{item.label}</span>
        {item.note && <span className="block text-xs text-muted">{item.note}</span>}
      </span>
    </Link>
  );
}

export function PublicHeader({ active, wide = false }: { active?: HeaderSection; wide?: boolean }) {
  const pathname = usePathname() || "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<"tools" | "pages" | null>(null);
  const [mobileGroup, setMobileGroup] = useState<"tools" | "pages" | null>(null);
  const [cmsHeader, setCmsHeader] = useState<{ brand: string; nav: CmsNavItem[] } | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let alive = true;
    const now = Date.now();
    if (cachedNavPayload && now < cachedNavPayload.expires) {
      Promise.resolve().then(() => {
        if (alive && cachedNavPayload) setCmsHeader({ brand: cachedNavPayload.brand, nav: cachedNavPayload.nav });
      });
      return () => { alive = false; };
    }
    fetch("/api/public/seo/bootstrap", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data?.nav) return;
        const brand = data.global?.brand_name || "ApplyAlter";
        cachedNavPayload = { brand, nav: data.nav, expires: Date.now() + 15_000 };
        setCmsHeader({ brand, nav: data.nav });
      })
      .catch(() => { /* fallback to built-in nav */ });
    return () => { alive = false; };
  }, [pathname]);

  const brandName = cmsHeader?.brand || "ApplyAlter";
  const mainLinks = cmsHeader ? mapCmsNav(cmsHeader.nav, "main") : DEFAULT_MAIN_LINKS;
  const toolLinks = cmsHeader ? mapCmsNav(cmsHeader.nav, "tools") : DEFAULT_TOOL_LINKS;
  const pageGroups: Array<{ title: string; items: MenuLink[] }> = [
    { title: "Guide", items: cmsHeader ? mapCmsNav(cmsHeader.nav, "pages_guide") : DEFAULT_GUIDE_LINKS },
    { title: "Company & Legal", items: cmsHeader ? mapCmsNav(cmsHeader.nav, "pages_legal") : DEFAULT_LEGAL_LINKS },
  ].filter((g) => g.items.length > 0);

  const current = active ?? inferActive(pathname);
  const isToolsActive =
    current === "builder" ||
    current === "score" ||
    toolLinks.some((item) => isItemActive(pathname, item));
  const isPagesActive =
    current === "legal" ||
    pageGroups.some((g) => g.items.some((item) => isItemActive(pathname, item)));
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-6xl px-5";

  useEffect(() => {
    setOpenDropdown(null);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!openDropdown) return;
    const onMouseDown = (e: globalThis.MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenDropdown(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openDropdown]);

  function handleLogoClick(e: MouseEvent<HTMLAnchorElement>) {
    setMenuOpen(false);
    setOpenDropdown(null);
    if (pathname === "/") {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const navTabCls = (isActive: boolean) =>
    `focus-ring inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition ${isActive ? "bg-surface-2 text-foreground" : "text-muted hover:bg-surface-2/60 hover:text-foreground"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className={`mx-auto flex h-16 items-center justify-between gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${containerCls}`}>
        <Link
          href="/"
          onClick={handleLogoClick}
          className="focus-ring flex shrink-0 items-center gap-2 justify-self-start rounded-lg transition hover:opacity-85 sm:gap-2.5"
          aria-label={`${brandName} home`}
        >
          <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <Sparkles className="h-[18px] w-[18px]" aria-hidden />
          </span>
          <span className="text-base font-semibold tracking-tight sm:text-lg">{brandName}</span>
        </Link>

        <nav ref={navRef} aria-label="Main navigation" className="hidden items-center gap-1 justify-self-center lg:flex">
          {mainLinks.map((item) => {
            const activeMain = isItemActive(pathname, item) || (item.href === "/" && current === "home");
            return (
              <Link
                key={`${item.href}-${item.label}`}
                href={item.href}
                target={item.newTab ? "_blank" : undefined}
                rel={item.newTab ? "noopener noreferrer" : undefined}
                aria-current={activeMain ? "page" : undefined}
                className={navTabCls(activeMain)}
              >
                {item.label}
              </Link>
            );
          })}

          {toolLinks.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((v) => (v === "tools" ? null : "tools"))}
                aria-expanded={openDropdown === "tools"}
                aria-haspopup="menu"
                className={navTabCls(isToolsActive || openDropdown === "tools")}
              >
                Tools
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${openDropdown === "tools" ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>

              {openDropdown === "tools" && (
                <div
                  role="menu"
                  aria-label="Tools"
                  className="card absolute top-full left-1/2 mt-2 w-72 -translate-x-1/2 p-2"
                  style={{ boxShadow: "var(--shadow-lg)" }}
                >
                  <div className="space-y-0.5">
                    {toolLinks.map((item) => (
                      <MenuItemRow
                        key={`${item.href}-${item.label}`}
                        item={item}
                        pathname={pathname}
                        onSelect={() => setOpenDropdown(null)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {pageGroups.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((v) => (v === "pages" ? null : "pages"))}
                aria-expanded={openDropdown === "pages"}
                aria-haspopup="menu"
                className={navTabCls(isPagesActive || openDropdown === "pages")}
              >
                Pages
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${openDropdown === "pages" ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>

              {openDropdown === "pages" && (
                <div
                  role="menu"
                  aria-label="Pages"
                  className="card absolute top-full left-1/2 mt-2 w-[27rem] -translate-x-1/2 p-4"
                  style={{ boxShadow: "var(--shadow-lg)" }}
                >
                  <div className={`grid gap-4 ${pageGroups.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                    {pageGroups.map((group) => (
                      <div key={group.title}>
                        <p className="px-2.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                          {group.title}
                        </p>
                        <div className="mt-1.5 space-y-0.5">
                          {group.items.map((item) => (
                            <MenuItemRow
                              key={`${item.href}-${item.label}`}
                              item={item}
                              pathname={pathname}
                              onSelect={() => setOpenDropdown(null)}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 justify-self-end sm:gap-2">
          <span className="flex sm:hidden">
            <ThemeToggleButton />
          </span>
          <span className="hidden sm:flex">
            <ThemeToggleButton variant="pill" />
          </span>
          <Link href="/login" className={buttonClass("ghost", "md", "max-sm:hidden px-3 sm:px-4")}>
            Log in
          </Link>
          <Link href="/signup" className={buttonClass("primary", "md", "px-3 sm:px-4")}>
            <span className="sm:hidden">Sign up</span>
            <span className="hidden sm:inline">Sign up free</span>
          </Link>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-foreground lg:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-border/80 bg-background/95 backdrop-blur-md lg:hidden">
          <nav aria-label="Mobile navigation" className={`mx-auto flex flex-col gap-1 py-3 ${containerCls}`}>
            {mainLinks.map((item) => {
              const activeMain = isItemActive(pathname, item) || (item.href === "/" && current === "home");
              return (
                <Link
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  target={item.newTab ? "_blank" : undefined}
                  rel={item.newTab ? "noopener noreferrer" : undefined}
                  aria-current={activeMain ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={`rounded-lg px-3 py-2.5 text-sm font-medium transition ${activeMain ? "bg-surface-2 text-foreground" : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                    }`}
                >
                  {item.label}
                </Link>
              );
            })}

            {toolLinks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setMobileGroup((v) => (v === "tools" ? null : "tools"))}
                  aria-expanded={mobileGroup === "tools"}
                  className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${isToolsActive || mobileGroup === "tools"
                    ? "bg-surface-2 text-foreground"
                    : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                    }`}
                >
                  <span>Tools</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${mobileGroup === "tools" ? "rotate-180" : ""}`}
                    aria-hidden
                  />
                </button>
                {mobileGroup === "tools" && (
                  <div className="ml-3 flex flex-col gap-0.5 border-l border-border pl-3 py-1">
                    {toolLinks.map((item) => {
                      const activeItem = isItemActive(pathname, item);
                      return (
                        <Link
                          key={`${item.href}-${item.label}`}
                          href={item.href}
                          aria-current={activeItem ? "page" : undefined}
                          onClick={() => setMenuOpen(false)}
                          className={`rounded-lg px-2.5 py-2 text-sm transition ${activeItem
                            ? "bg-surface-2 font-semibold text-foreground"
                            : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                            }`}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {pageGroups.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setMobileGroup((v) => (v === "pages" ? null : "pages"))}
                  aria-expanded={mobileGroup === "pages"}
                  className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${isPagesActive || mobileGroup === "pages"
                    ? "bg-surface-2 text-foreground"
                    : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                    }`}
                >
                  <span>Pages</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${mobileGroup === "pages" ? "rotate-180" : ""}`}
                    aria-hidden
                  />
                </button>
                {mobileGroup === "pages" && (
                  <div className="ml-3 space-y-3 border-l border-border pl-3 py-1">
                    {pageGroups.map((group) => (
                      <div key={group.title}>
                        <p className="px-2 text-[11px] font-semibold tracking-wider text-muted uppercase">{group.title}</p>
                        <div className="mt-1 flex flex-col gap-0.5">
                          {group.items.map((item) => {
                            const activeItem = isItemActive(pathname, item);
                            return (
                              <Link
                                key={`${item.href}-${item.label}`}
                                href={item.href}
                                aria-current={activeItem ? "page" : undefined}
                                onClick={() => setMenuOpen(false)}
                                className={`rounded-lg px-2.5 py-2 text-sm transition ${activeItem
                                  ? "bg-surface-2 font-semibold text-foreground"
                                  : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                                  }`}
                              >
                                {item.label}
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="mt-2 flex items-center gap-2 border-t border-border/70 pt-3 sm:hidden">
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className={buttonClass("secondary", "md", "flex-1 justify-center")}
              >
                Log in
              </Link>
              <Link
                href="/signup"
                onClick={() => setMenuOpen(false)}
                className={buttonClass("primary", "md", "flex-1 justify-center")}
              >
                Sign up free
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

export const SiteHeader = PublicHeader;
