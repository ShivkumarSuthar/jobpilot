import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

export const alt = `${SITE.name}: Get shortlisted, calmly.`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#12372a",
          color: "#fafbf7",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="52" height="52" viewBox="0 0 64 64">
            <polygon points="32,6 4,58 22,58" fill="#e8f7ef" />
            <path d="M21 30 h5 M15.5 40 h8.5 M10 50 h12" stroke="#12372a" strokeWidth="2.6" strokeLinecap="round" />
            <polygon points="32,6 42,58 60,58" fill="#3fa66b" />
          </svg>
          <span style={{ fontSize: 38, fontWeight: 700, letterSpacing: "-0.03em", color: "#ffffff" }}>
            applyalter
          </span>
        </div>
        <div style={{ fontSize: 74, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-0.04em", maxWidth: 960 }}>
          Get shortlisted, calmly.
        </div>
        <div style={{ fontSize: 28, color: "#cfe7d9" }}>
          Fewer applications, better ones, and nothing invented.
        </div>
      </div>
    ),
    size,
  );
}
