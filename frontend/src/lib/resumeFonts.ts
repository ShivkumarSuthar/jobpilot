/**
 * The resume fonts, the same static files the PDF embeds (backend agent/fonts, SIL Open Font License), self-hosted
 * by next/font so the preview and the downloaded PDF set text the same way. Loaded only where a resume is shown.
 */
import localFont from "next/font/local";

const dmSans = localFont({
  src: [
    { path: "../fonts/resume/DMSans-Regular.woff", weight: "400" },
    { path: "../fonts/resume/DMSans-SemiBold.woff", weight: "600" },
  ],
  variable: "--rf-dm-sans",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const newsreader = localFont({
  // only the SemiBold cut is used (headings and the name)
  src: [{ path: "../fonts/resume/Newsreader-SemiBold.woff", weight: "600" }],
  variable: "--rf-newsreader",
  display: "swap",
  fallback: ["Georgia", "serif"],
});
const jakarta = localFont({
  src: [
    { path: "../fonts/resume/PlusJakartaSans-Regular.woff", weight: "400" },
    { path: "../fonts/resume/PlusJakartaSans-SemiBold.woff", weight: "600" },
  ],
  variable: "--rf-jakarta",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const geist = localFont({
  src: [
    { path: "../fonts/resume/Geist-Regular.woff", weight: "400" },
    { path: "../fonts/resume/Geist-SemiBold.woff", weight: "600" },
  ],
  variable: "--rf-geist",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

/** Classes that define the --rf-* font variables; put them on the resume's root element. */
export const RESUME_FONT_VARS = [dmSans.variable, newsreader.variable, jakarta.variable, geist.variable].join(" ");
