import type { CSSProperties } from "react";

/**
 * ApplyAlter Brand Mark: "a resume folded into an A".
 * - light variant (on #fff / #fafbf7 / #e8f7ef): left page #cfe7d9, fold #12372a
 * - dark variant (on #12372a): left page #e8f7ef, fold #3fa66b
 * Wordmark is always lowercase ("applyalter") per Brand System spec.
 */
export function BrandLogoIcon({
  size = 28,
  variant = "light",
  detailed,
  className = "",
  style,
}: {
  size?: number;
  variant?: "light" | "dark";
  detailed?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const showLines = detailed ?? size >= 28;
  const pageFill = variant === "dark" ? "#f1e6cf" : "#e6d6b4";
  const foldFill = variant === "dark" ? "#c8553d" : "#24414a";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
      style={style}
    >
      <polygon points="32,6 4,58 22,58" fill={pageFill} />
      {showLines && (
        <path
          d="M21 30 h5 M15.5 40 h8.5 M10 50 h12"
          stroke="#24414a"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
      <polygon points="32,6 42,58 60,58" fill={foldFill} className={variant === "dark" ? undefined : "dark:fill-[#c8553d]"} />
    </svg>
  );
}

export function BrandLockup({
  brandName = "applyalter",
  variant = "light",
  iconSize = 28,
  textClassName = "text-[20px]",
  gapClassName = "gap-2.5",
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
          variant === "dark" ? "text-white" : "text-[#24414a] dark:text-[#efe3c8]"
        } ${textClassName}`}
      >
        {wordmark}
      </span>
    </span>
  );
}
