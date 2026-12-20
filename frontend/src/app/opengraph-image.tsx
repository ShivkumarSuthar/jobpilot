import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";
import { BRAND } from "@/lib/palette";

export const alt = `${SITE.name}: AI-powered job assistant for India`;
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
          background: BRAND.ink,
          color: BRAND.white,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <svg width="52" height="52" viewBox="0 0 64 64">
            <polygon points="32,6 4,58 19,58 32,31" fill={BRAND.riso} />
            <polygon points="32,6 45,58 60,58 32,31" fill={BRAND.forest} />
            <polygon points="32,24 19,58 28.5,58 32,46 35.5,58 45,58" fill={BRAND.slate} />
          </svg>
          <span style={{ fontSize: 38, fontWeight: 700, letterSpacing: "-0.03em", color: BRAND.white }}>
            applyalter
          </span>
        </div>
        <div style={{ fontSize: 66, fontWeight: 700, lineHeight: 1.06, letterSpacing: "-0.04em", maxWidth: 960 }}>
          Stop applying blindly. Make yourself shortlist-ready first.
        </div>
        <div style={{ fontSize: 28, color: BRAND.faintOnInk }}>
          Your AI-powered job assistant in Chrome.
        </div>
      </div>
    ),
    size,
  );
}
