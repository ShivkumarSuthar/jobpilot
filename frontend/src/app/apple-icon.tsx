import { ImageResponse } from "next/og";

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
          background: "#24414a",
        }}
      >
        <svg width="116" height="116" viewBox="0 0 64 64">
          <polygon points="32,6 4,58 22,58" fill="#f1e6cf" />
          <path d="M21 30 h5 M15.5 40 h8.5 M10 50 h12" stroke="#24414a" strokeWidth="2.6" strokeLinecap="round" />
          <polygon points="32,6 42,58 60,58" fill="#c8553d" />
        </svg>
      </div>
    ),
    size,
  );
}
