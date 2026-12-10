import type { CSSProperties } from "react";
import { BRAND } from "@/lib/palette";

/**
 * ApplyAlter Brand Mark: "3-Sheet Tailored Chevron" (Concept 3).
 * Fixed tri-theme colours (lib/palette.ts BRAND), transparent background in every theme variant:
 * - left wing: Riso vermilion (#b9482f)
 * - right wing: Forest emerald (#1f7a4d)
 * - inner tailored A-spear: Slate indigo (#4f46e5)
 * Wordmark is always lowercase ("applyalter") per Brand System spec.
 */
export function BrandLogoIcon({
  size = 28,
  className = "",
  style,
}: {
  size?: number;
  variant?: "light" | "dark";
  detailed?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
      style={style}
    >
      <polygon points="32,6 4,58 19,58 32,31" fill={BRAND.riso} />
      <polygon points="32,6 45,58 60,58 32,31" fill={BRAND.forest} />
      <polygon points="32,24 19,58 28.5,58 32,46 35.5,58 45,58" fill={BRAND.slate} />
    </svg>
  );
}

export function BrandLockup({
  brandName = "applyalter",
  variant = "light",
  iconSize = 28,
  textClassName = "text-[20px]",
  gapClassName = "gap-1",
}: {
  brandName?: string;
  variant?: "light" | "dark";
  iconSize?: number;
  textClassName?: string;
  gapClassName?: string;
}) {
  const wordmark = brandName.trim().toLowerCase() === "applyalter" ? "applyalter" : brandName;
  return (
    <span className={`inline-flex items-center ${gapClassName}`}>
      <BrandLogoIcon size={iconSize} variant={variant} />
      <span
        className={`font-bold tracking-[-0.03em] leading-none ${
          variant === "dark" ? "text-white" : "text-[#151a23] dark:text-white"
        } ${textClassName}`}
      >
        {wordmark}
      </span>
    </span>
  );
}
