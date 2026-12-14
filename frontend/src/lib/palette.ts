/* Brand colour variants. Admin -> Email & site -> Brand theme picks one at runtime; otherwise the site's look comes from ONE switch: NEXT_PUBLIC_PALETTE (riso | slate | forest), set in
   backend/.env.development / .env.production (next.config.ts reads it from there) or the environment.
   - CSS colours live in src/app/palettes.css (one block per variant, light + dark); <html data-palette> picks one.
   - This file holds the same colours for places CSS can't reach: OG/share images, app icon, manifest,
     browser theme colour, the error page and the Razorpay checkout.
   The Chrome extension has its own copy of the variants (frontend/extension/panel.css); its switch is
   data-palette on <html> in panel.html. Keep both on the same variant. */

export type PaletteName = "riso" | "slate" | "forest";

export type Palette = {
  label: string;
  bg: string; // light canvas
  darkBg: string; // dark canvas
  ink: string; // text on the light canvas
  muted: string;
  deep: string; // dark blocks (share images, app icon)
  onDeep: string; // text on deep
  onDeepFaint: string;
  onDeepMuted: string;
  accent: string; // primary buttons, logo fold
  accentFg: string; // text on accent
  chip: string; // neutral chip / logo page on light
};

export const PALETTES: Record<PaletteName, Palette> = {
  // A · Riso poster: cream paper, teal ink, vermilion (2026-12-07 → 2026-12-10)
  riso: {
    label: "A · Riso",
    bg: "#f1e6cf",
    darkBg: "#142429",
    ink: "#1f3a42",
    muted: "#56696e",
    deep: "#24414a",
    onDeep: "#f1e6cf",
    onDeepFaint: "#e4d9bf",
    onDeepMuted: "#c9bfa6",
    accent: "#b9482f",
    accentFg: "#fff7ea",
    chip: "#e6d6b4",
  },
  // B · Slate: cool white, ink, indigo (current, since 2026-12-10)
  slate: {
    label: "B · Slate",
    bg: "#f5f6f8",
    darkBg: "#0f1115",
    ink: "#151a23",
    muted: "#5b6474",
    deep: "#151a23",
    onDeep: "#f5f6f8",
    onDeepFaint: "#d5dae3",
    onDeepMuted: "#a7b0bf",
    accent: "#4f46e5",
    accentFg: "#ffffff",
    chip: "#e5e7eb",
  },
  // C · Forest: off-white, deep green, lime highlight
  forest: {
    label: "C · Forest",
    bg: "#f3f5ee",
    darkBg: "#101712",
    ink: "#1a2a20",
    muted: "#5a6a5e",
    deep: "#1c2b22",
    onDeep: "#f3f5ee",
    onDeepFaint: "#dfe7d8",
    onDeepMuted: "#b4c2b0",
    accent: "#1f7a4d",
    accentFg: "#ffffff",
    chip: "#e2e8d6",
  },
};

const wanted = process.env.NEXT_PUBLIC_PALETTE?.trim().toLowerCase() as PaletteName | undefined;
/* The .env default. Admin -> Email & site -> Brand theme overrides it at runtime (resolvePalette). */
export const PALETTE: PaletteName = wanted && wanted in PALETTES ? wanted : "slate";
export const P: Palette = PALETTES[PALETTE];

/* The variant to paint: the one saved in Admin when set, else the .env default. */
export function resolvePalette(saved?: string | null): PaletteName {
  const v = (saved || "").trim().toLowerCase();
  return v in PALETTES ? (v as PaletteName) : PALETTE;
}

/* Paint a palette now, without a reload: the root layout's data-palette comes from a public bootstrap cached for
   60 s, and in-app navigation never re-renders it, so the app also applies the one /api/auth/me returns
   (AccessGate) and the one the admin just saved (BrandThemeCard -> other tabs via BroadcastChannel, ThemeSync). */
const THEME_CHANNEL = "applyalter:theme";

export function applyPalette(saved?: string | null): void {
  if (typeof document === "undefined") return;
  const p = resolvePalette(saved);
  if (document.documentElement.dataset.palette !== p) document.documentElement.dataset.palette = p;
}

/** Tell this browser's other open tabs that the admin saved a new palette. */
export function broadcastPalette(saved: string): void {
  try {
    const ch = new BroadcastChannel(THEME_CHANNEL);
    ch.postMessage(saved);
    ch.close();
  } catch {
    /* old browser: other tabs update on their next load */
  }
}

/** Repaint when another tab saved a palette. Returns the unsubscribe function. */
export function onPaletteBroadcast(): () => void {
  try {
    const ch = new BroadcastChannel(THEME_CHANNEL);
    ch.onmessage = (e) => applyPalette(typeof e.data === "string" ? e.data : "");
    return () => ch.close();
  } catch {
    return () => {};
  }
}

/* The LOGO and everything that leaves the site (favicon, app icon, share images, manifest, extension icons)
   use these fixed colours, never the theme: the brand looks the same on social media whatever variant the
   admin picks. Concept 3 ("3-Sheet Tailored Chevron") combines all three theme accents (Riso, Slate, Forest)
   into one unified mark across light, dark, and all three theme canvases. Same values in
   frontend/extension (panel.css .logo-svg) and scripts/make-icons.mjs. */
export const BRAND = {
  riso: "#b9482f", // left wing (A · Riso vermilion)
  slate: "#4f46e5", // center tailored A-spear (B · Slate indigo)
  forest: "#1f7a4d", // right wing (C · Forest emerald)
  ink: "#151a23", // tile/background of icons and share images, wordmark on light
  page: "#c5cad3",
  white: "#ffffff", // text on ink
  foldOnDark: "#a7b0bf", // muted text on ink
  faintOnInk: "#d5dae3", // secondary text on ink
  chip: "#e5e7eb", // chip on share images
} as const;
