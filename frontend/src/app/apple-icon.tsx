import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/palette";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BRAND.white,
        }}
      >
        <svg width="148" height="148" viewBox="0 0 64 64">
          <polygon points="32,6 4,58 19,58 32,31" fill={BRAND.riso} />
          <polygon points="32,6 45,58 60,58 32,31" fill={BRAND.forest} />
          <polygon points="32,24 19,58 28.5,58 32,46 35.5,58 45,58" fill={BRAND.slate} />
        </svg>
      </div>
    ),
    size,
  );
}
