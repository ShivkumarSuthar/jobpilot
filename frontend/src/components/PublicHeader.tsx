"use client";

import { ArrowRight, Award, ChevronDown, Chrome, FilePenLine, Files, FileSearch, KeyRound, ListChecks, Menu, Puzzle, ShieldAlert, UserRoundCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { Portal } from "@/components/Portal";
import { CHROME_STORE_URL } from "@/lib/site";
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

// What the header shows before the menu from Admin -> Website -> Nav has loaded. Same content as its defaults
// (cms_seo.py TOOL_NAV / RESOURCE_NAV), so nothing jumps when it arrives.
const DEFAULT_MAIN_LINKS: MenuLink[] = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
];

const DEFAULT_TOOL_LINKS: MenuLink[] = [
  { href: "/ats-resume-checker", label: "ATS Resume Checker", note: "Scan & fix readability" },
  { href: "/resume-keyword-checker", label: "Keyword Checker", note: "Find missing JD skills" },
  { href: "/resume-bullet-checker", label: "Bullet Point Checker", note: "Impact & metric score" },
  { href: "/resume-length-checker", label: "Length Checker", note: "1-page vs 2-page check" },
  { href: "/resume-builder", label: "Resume Builder", note: "3 ATS templates, live A4" },
  { href: "/linkedin-profile-checker", label: "Profile Checker", note: "Score LinkedIn & Naukri" },
  { href: "/fake-job-checker", label: "Fake Job Checker", note: "Spot scam & red flags" },
  { href: "/resume-score", label: "Resume Score", note: "Benchmark vs real JDs" },
  { href: "/chrome-extension", label: "Chrome Extension", note: "LinkedIn, Indeed & Workday autofill" },
].map((t) => ({ ...t, icon: iconForHref(t.href) }));

const DEFAULT_LEARN_LINKS: MenuLink[] = [
  { href: "/blog", label: "Blog", note: "Resume, interview & hiring tips" },
  { href: "/guides", label: "Guides", note: "Tailoring, matching & tracking" },
  { href: "/how-it-works", label: "How it works", note: "Setup to morning shortlist" },
  { href: "/#faq", label: "FAQ", note: "Common questions answered" },
];

const DEFAULT_COMPANY_LINKS: MenuLink[] = [
  { href: "/about", label: "About", note: "Who we are & our principles" },
  { href: "/careers", label: "Careers", note: "Open roles at ApplyAlter" },
  { href: "/contact", label: "Contact us", note: "Support & business details" },
];

// The left column of the Tools menu; every other tool goes to the right one.
const RESUME_CHECKS = ["/ats-resume-checker", "/resume-keyword-checker", "/resume-bullet-checker", "/resume-length-checker"];

type MenuGroup = { title: string; items: MenuLink[] };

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
  const Icon = href.includes("ats-resume-checker") ? FileSearch
    : href.includes("keyword-checker") ? KeyRound
    : href.includes("bullet-checker") ? ListChecks
    : href.includes("length-checker") ? Files
    : href.includes("resume-builder") ? FilePenLine
    : href.includes("profile-checker") ? UserRoundCheck
    : href.includes("fake-job-checker") ? ShieldAlert
    : href.includes("resume-score") ? Award
    : href.includes("extension") ? Puzzle
    : null;
  return Icon ? <Icon className="h-[21px] w-[21px]" strokeWidth={1.7} aria-hidden /> : undefined;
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

function MenuItemRow({ item, pathname, onSelect }: { item: MenuLink; pathname: string; onSelect: () => void }) {
  const active = isItemActive(pathname, item);
  return (
    <Link prefetch={false}
      href={item.href}
      role="menuitem"
      target={item.newTab ? "_blank" : undefined}
      rel={item.newTab ? "noopener noreferrer" : undefined}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      className={`focus-ring flex items-start gap-3 rounded-[12px] px-3 py-2 transition hover:bg-[var(--mint)] ${active ? "bg-[var(--mint)]/60" : ""}`}
    >
      {item.icon && <span className="mt-0.5 shrink-0 text-[var(--accent)]">{item.icon}</span>}
      <span className="min-w-0">
        <span className="block text-[15px] leading-5 font-semibold text-[var(--foreground)]">{item.label}</span>
        {item.note && <span className="block text-[13px] leading-[18px] text-muted">{item.note}</span>}
      </span>
    </Link>
  );
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 10 6" className={`ml-0.5 h-[6px] w-[10px] transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true">
      <path d="M1.2.6h7.6c.5 0 .8.6.4 1L5.5 5.4a.7.7 0 0 1-1 0L.8 1.6C.4 1.2.7.6 1.2.6Z" fill="currentColor" />
    </svg>
  );
}

/** One header menu: a button, a small pointer under it, and a panel centred under the whole menu bar. */
function MegaMenu({ label, open, active, groups, footer, pathname, onToggle, onSelect, tabCls }: {
  label: string;
  open: boolean;
  active: boolean;
  groups: MenuGroup[];
  footer?: MenuLink;
  pathname: string;
  onToggle: () => void;
  onSelect: () => void;
  tabCls: string;
}) {
  return (
    <div>
      <div className="relative">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-current={active ? "true" : undefined}
          className={tabCls}
        >
          {label}
          <Caret open={open} />
        </button>
        {open && (
          <span aria-hidden="true" className="absolute top-[calc(100%+15px)] left-1/2 z-20 h-3 w-3 -translate-x-1/2 rotate-45 border-t border-l border-[var(--line)] bg-[var(--surface)]" />
        )}
      </div>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="absolute top-[calc(100%+21px)] left-1/2 z-10 w-[500px] -translate-x-1/2 overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)]"
          style={{ boxShadow: "var(--shadow-lg)" }}
        >
          <div className="grid grid-cols-2 gap-x-2 p-3 pt-4">
            {groups.map((g) => (
              <div key={g.title}>
                <p className="mb-1.5 px-3 text-[12px] font-medium tracking-[0.06em] text-muted uppercase">{g.title}</p>
                <div className="space-y-0.5">
                  {g.items.map((item) => (
                    <MenuItemRow key={`${item.href}-${item.label}`} item={item} pathname={pathname} onSelect={onSelect} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {footer && (
            <Link prefetch={false}
              href={footer.href}
              role="menuitem"
              onClick={onSelect}
              className="focus-ring flex items-center gap-3 border-t border-[var(--line)] px-6 py-3.5 transition hover:bg-[var(--mint)]"
            >
              <span className="shrink-0 text-[var(--accent)]">{footer.icon}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-muted">
                <b className="text-[14px] font-semibold text-[var(--foreground)]">{footer.label}</b>
                {footer.note ? ` — ${footer.note}` : ""}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

export function PublicHeader({ active, wide = false }: { active?: HeaderSection; wide?: boolean }) {
  const pathname = usePathname() || "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<"tools" | "pages" | null>(null);
  const [mobileGroup, setMobileGroup] = useState<"tools" | "pages" | null>("tools");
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
        cachedNavPayload = { brand, nav: data.nav, expires: Date.now() + 300_000 };
        setCmsHeader({ brand, nav: data.nav });
      })
      .catch(() => { /* fallback to built-in nav */ });
    return () => { alive = false; };
  }, [pathname]);

  const brandName = cmsHeader?.brand || "ApplyAlter";
  // A saved menu that still has "Home" in the bar is the long one from before 2026-12-26 (the website updates a few
  // minutes before the backend shortens it): show the built-in menu instead. The logo is the Home link.
  const savedNav = cmsHeader && !cmsHeader.nav.some((n) => n.menu_group === "main" && n.resolved_href === "/") ? cmsHeader.nav : null;
  const mainLinks = savedNav ? mapCmsNav(savedNav, "main") : DEFAULT_MAIN_LINKS;
  const toolLinks = savedNav ? mapCmsNav(savedNav, "tools") : DEFAULT_TOOL_LINKS;
  const extensionLink = toolLinks.find((t) => t.href.includes("extension"));
  const toolGroups: MenuGroup[] = [
    { title: "Resume checks (free)", items: toolLinks.filter((t) => RESUME_CHECKS.includes(t.href)) },
    { title: "Build & protect", items: toolLinks.filter((t) => t !== extensionLink && !RESUME_CHECKS.includes(t.href)) },
  ].filter((g) => g.items.length > 0);
  const pageGroups: MenuGroup[] = [
    { title: "Learn", items: savedNav ? mapCmsNav(savedNav, "pages_guide") : DEFAULT_LEARN_LINKS },
    { title: "Company", items: savedNav ? mapCmsNav(savedNav, "pages_legal") : DEFAULT_COMPANY_LINKS },
  ].filter((g) => g.items.length > 0);

  const current = active ?? inferActive(pathname);
  const isToolsActive =
    current === "builder" ||
    current === "score" ||
    toolLinks.some((item) => isItemActive(pathname, item));
  const isPagesActive =
    current === "legal" ||
    pageGroups.some((g) => g.items.some((item) => isItemActive(pathname, item)));
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-[1240px] px-5 sm:px-8";

  useEffect(() => {
    setOpenDropdown(null);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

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

  const navTabCls = (on: boolean) =>
    `focus-ring inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-1.5 py-1.5 text-[15px] font-medium whitespace-nowrap transition ${
      on ? "text-[var(--accent)]" : "text-body hover:text-[var(--foreground)]"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)]/80 bg-[var(--background)]/92 backdrop-blur-md supports-[backdrop-filter]:bg-[var(--background)]/85">
      {/* Three columns with equal sides, so the menu sits in the true middle whatever the logo and buttons measure. */}
      <div className={`mx-auto flex min-h-[60px] items-center justify-between gap-3 py-2.5 sm:min-h-[72px] sm:gap-6 sm:py-3.5 lg:grid lg:min-h-[78px] lg:grid-cols-[1fr_auto_1fr] lg:py-4 ${containerCls}`}>
        <Link prefetch={false}
          href="/"
          onClick={handleLogoClick}
          className="focus-ring flex w-fit shrink-0 items-center rounded-[8px] transition hover:opacity-85"
          aria-label={`${brandName} home`}
        >
          <BrandLockup brandName={brandName} variant="light" iconSize={34} textClassName="text-[20px] tracking-[-0.02em]" />
        </Link>

        <nav ref={navRef} aria-label="Main navigation" className="relative hidden items-center gap-6 lg:flex xl:gap-8">
          {toolLinks.length > 0 && (
            <MegaMenu
              label="Tools"
              open={openDropdown === "tools"}
              active={isToolsActive}
              groups={toolGroups}
              footer={extensionLink}
              pathname={pathname}
              onToggle={() => setOpenDropdown((v) => (v === "tools" ? null : "tools"))}
              onSelect={() => setOpenDropdown(null)}
              tabCls={navTabCls(openDropdown ? openDropdown === "tools" : isToolsActive)}
            />
          )}
          {mainLinks.map((item) => {
            const activeMain = isItemActive(pathname, item);
            return (
              <Link prefetch={false}
                key={`${item.href}-${item.label}`}
                href={item.href}
                target={item.newTab ? "_blank" : undefined}
                rel={item.newTab ? "noopener noreferrer" : undefined}
                aria-current={activeMain ? "page" : undefined}
                className={navTabCls(activeMain && !openDropdown)}
              >
                {item.label}
              </Link>
            );
          })}
          {pageGroups.length > 0 && (
            <MegaMenu
              label="Resources"
              open={openDropdown === "pages"}
              active={isPagesActive}
              groups={pageGroups}
              pathname={pathname}
              onToggle={() => setOpenDropdown((v) => (v === "pages" ? null : "pages"))}
              onSelect={() => setOpenDropdown(null)}
              tabCls={navTabCls(openDropdown ? openDropdown === "pages" : isPagesActive)}
            />
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5 justify-self-end">
          <div className="hidden lg:flex lg:items-center lg:gap-4">
            <Link prefetch={false}
              href="/login"
              className="focus-ring inline-flex items-center justify-center rounded-[12px] px-2.5 py-2 text-[15px] font-medium whitespace-nowrap text-[var(--foreground)] transition hover:bg-[var(--mint)]/60"
            >
              Log in
            </Link>
            {/* Desktop: the extension is the product, so the main header action installs it. Phones keep
                "Start free" in the menu (Chrome extensions don't install on phones). */}
            <a
              href={CHROME_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-4 py-3 text-[15px] whitespace-nowrap font-semibold text-white transition hover:bg-[var(--green-hover)]"
            >
              <Chrome className="h-[17px] w-[17px] shrink-0" aria-hidden />
              Add to Chrome
            </a>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-expanded={menuOpen}
            aria-controls="public-drawer"
            aria-label="Open menu"
            className="focus-ring inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[12px] text-[var(--foreground)] transition hover:bg-[var(--mint)]/60 lg:hidden"
          >
            <Menu className="h-[22px] w-[22px]" />
          </button>
        </div>
      </div>

      <Portal>
        <div className={`fixed inset-0 z-50 lg:hidden ${menuOpen ? "" : "pointer-events-none"}`} aria-hidden={!menuOpen}>
          <div
            className={`absolute inset-0 bg-black/45 transition-opacity duration-300 ${menuOpen ? "opacity-100" : "opacity-0"}`}
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          {/* Slides in from the right; width fits every phone (320px up) and tablets */}
          <div
            id="public-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            inert={!menuOpen}
            className={`absolute top-0 right-0 flex h-[100dvh] w-[min(86vw,380px)] flex-col bg-[var(--background)] shadow-2xl transition-transform duration-300 ease-out ${
              menuOpen ? "translate-x-0" : "translate-x-full"
            }`}
          >
            <div className="flex min-h-[60px] shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-4 pt-[env(safe-area-inset-top)] sm:min-h-[72px] sm:px-5">
              <BrandLockup brandName={brandName} variant="light" iconSize={30} textClassName="text-[20px] tracking-[-0.02em]" />
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-[12px] text-[var(--foreground)] hover:bg-[var(--mint)]/60"
              >
                <X className="h-[22px] w-[22px]" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-4">
                <div className="space-y-0.5">
                  {toolLinks.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setMobileGroup((v) => (v === "tools" ? null : "tools"))}
                        aria-expanded={mobileGroup === "tools"}
                        className={`focus-ring flex w-full cursor-pointer items-center justify-between rounded-[12px] min-h-[46px] px-3 py-2 text-left text-[16px] transition ${
                          isToolsActive || mobileGroup === "tools"
                            ? "bg-surface-2/80 font-semibold text-foreground"
                            : "font-medium text-muted hover:bg-surface-2/50 hover:text-foreground"
                        }`}
                      >
                        <span>Tools</span>
                        <ChevronDown
                          className={`h-4 w-4 transition-transform ${mobileGroup === "tools" ? "rotate-180" : ""}`}
                          aria-hidden
                        />
                      </button>
                      {mobileGroup === "tools" && (
                        <div className="mt-1 ml-3 space-y-0.5 border-l border-border pl-3 py-1">
                          {toolLinks.map((item) => {
                            const activeItem = isItemActive(pathname, item);
                            return (
                              <Link prefetch={false}
                                key={`${item.href}-${item.label}`}
                                href={item.href}
                                aria-current={activeItem ? "page" : undefined}
                                onClick={() => setMenuOpen(false)}
                                className={`focus-ring flex min-h-[44px] items-center gap-3 rounded-[8px] px-2.5 py-2 text-[15px] transition ${
                                  activeItem
                                    ? "bg-surface-2 font-semibold text-foreground"
                                    : "text-muted hover:bg-surface-2/50 hover:text-foreground"
                                }`}
                              >
                                {item.icon && <span className="text-[var(--accent)] [&_svg]:h-[18px] [&_svg]:w-[18px]">{item.icon}</span>}
                                <span>{item.label}</span>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {mainLinks.map((item) => {
                    const activeMain = isItemActive(pathname, item);
                    return (
                      <Link prefetch={false}
                        key={`${item.href}-${item.label}`}
                        href={item.href}
                        target={item.newTab ? "_blank" : undefined}
                        rel={item.newTab ? "noopener noreferrer" : undefined}
                        aria-current={activeMain ? "page" : undefined}
                        onClick={() => setMenuOpen(false)}
                        className={`focus-ring flex items-center min-h-[46px] rounded-[12px] px-3 py-2.5 text-[16px] transition ${
                          activeMain
                            ? "bg-surface-2/80 font-semibold text-foreground"
                            : "font-medium text-muted hover:bg-surface-2/50 hover:text-foreground"
                        }`}
                      >
                        {item.label}
                      </Link>
                    );
                  })}

                  {pageGroups.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setMobileGroup((v) => (v === "pages" ? null : "pages"))}
                        aria-expanded={mobileGroup === "pages"}
                        className={`focus-ring flex w-full cursor-pointer items-center justify-between rounded-[12px] min-h-[46px] px-3 py-2 text-left text-[16px] transition ${
                          isPagesActive || mobileGroup === "pages"
                            ? "bg-surface-2/80 font-semibold text-foreground"
                            : "font-medium text-muted hover:bg-surface-2/50 hover:text-foreground"
                        }`}
                      >
                        <span>Resources</span>
                        <ChevronDown
                          className={`h-4 w-4 transition-transform ${mobileGroup === "pages" ? "rotate-180" : ""}`}
                          aria-hidden
                        />
                      </button>
                      {mobileGroup === "pages" && (
                        <div className="mt-1 ml-3 space-y-2.5 border-l border-border pl-3 py-1.5">
                          {pageGroups.map((group) => (
                            <div key={group.title}>
                              <p className="px-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
                                {group.title}
                              </p>
                              <div className="mt-1 space-y-0.5">
                                {group.items.map((item) => {
                                  const activeItem = isItemActive(pathname, item);
                                  return (
                                    <Link prefetch={false}
                                      key={`${item.href}-${item.label}`}
                                      href={item.href}
                                      aria-current={activeItem ? "page" : undefined}
                                      onClick={() => setMenuOpen(false)}
                                      className={`focus-ring flex min-h-[44px] items-center rounded-[8px] px-2 py-1.5 text-[15px] transition ${
                                        activeItem
                                          ? "bg-surface-2 font-semibold text-foreground"
                                          : "text-muted hover:bg-surface-2/50 hover:text-foreground"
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
                    </div>
                  )}
                </div>

                {/* Account CTA directly below links */}
                <div className="mt-auto border-t border-border/70 pt-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Link prefetch={false}
                      href="/login"
                      onClick={() => setMenuOpen(false)}
                      className="focus-ring inline-flex min-h-[48px] items-center justify-center rounded-[12px] border-[1.5px] border-[var(--line)] bg-surface text-sm font-semibold text-foreground transition hover:bg-surface-2"
                    >
                      Log in
                    </Link>
                    <Link prefetch={false}
                      href="/signup"
                      onClick={() => setMenuOpen(false)}
                      className="focus-ring inline-flex min-h-[48px] items-center justify-center rounded-[12px] bg-[var(--green)] text-sm font-semibold text-white transition hover:bg-[var(--green-hover)]"
                    >
                      Start free
                    </Link>
                  </div>
                </div>
            </nav>
          </div>
        </div>
      </Portal>
    </header>
  );
}

export const SiteHeader = PublicHeader;
